# SANAD ZERO — Physical boot experiment (A)

This image is built for a **real legacy-BIOS x86 machine**. The build workflow deliberately does not install or invoke QEMU.

## What this stage produces

- `sanad-zero-bios.iso`: GRUB2 BIOS/El Torito image loading the freestanding i386 Multiboot2 kernel.
- `sanad-kernel.elf`: the exact kernel ELF included in the ISO.
- `SHA256SUMS.txt`: integrity hashes.
- `eltorito-report.txt`: boot-catalog inspection output.

The workflow checks the Multiboot2 header, verifies there are no unresolved ELF symbols, inspects the ISO boot catalog, and uploads the image as the `sanad-zero-physical-boot-bios` Actions artifact.

## Physical test procedure

1. Download the artifact ZIP from the successful **SANAD physical boot image (no QEMU)** workflow run and extract it.
2. Verify the files with `sha256sum -c SHA256SUMS.txt`.
3. Write `sanad-zero-bios.iso` to a USB drive using a raw image writer (this erases the selected USB drive).
4. On the test PC, enable Legacy/CSM boot and boot from that USB. Secure Boot must be disabled for this unsigned experimental GRUB/kernel image.
5. Capture the physical machine's serial output from COM1 (115200 8N1) or a serial-over-USB adapter. A visible boot menu is not sufficient: the kernel must reach its own SANAD serial boot/self-test output.
6. Record the machine model, BIOS/CSM mode, storage controller mode, serial log, and whether the kernel reaches `SANAD API SERVER READY`.

## Hardware constraints discovered in the current kernel

This is a first hardware-port experiment, not a universal PC image:

- The kernel uses 32-bit x86 Multiboot2 and a GRUB legacy-BIOS boot path.
- Persistent storage is currently accessed through legacy primary-master IDE/ATA PIO ports. A machine exposing only AHCI/NVMe may not work until an AHCI/NVMe driver is added or firmware IDE compatibility mode is enabled.
- The current network path uses an RTL8139 PCI NIC driver. A machine without a compatible RTL8139 device will not provide the kernel network interface.
- Serial diagnostics use COM1. A machine without a usable serial port may boot without a convenient diagnostic log.

## Serial boot-provenance record

At the earliest assembly entry point, before the kernel changes the incoming registers, the boot stub preserves the Multiboot2 magic value and information pointer. After initializing COM1, the kernel emits a bounded, machine-readable record between `SANAD_BOOT_PROOF_BEGIN v1` and `SANAD_BOOT_PROOF_END`. The kernel rejects an invalid Multiboot2 magic value or a null information pointer. The build also verifies that both provenance symbols are present in the final ELF.

This record proves that this kernel reached its Multiboot2 entry path and retained the bootloader handoff values. It is **not** proof that the machine was physical hardware: a virtual machine can provide the same Multiboot2 interface. A valid A-stage runtime result still requires a trusted remote bare-metal lab to boot this exact artifact, capture the physical device's serial output, and provide device/boot-control evidence showing that no hypervisor or host OS executed the SANAD kernel.

## Evidence boundary

The build runner uses Ubuntu only as a compilation and image-assembly tool; that host does not execute the kernel. The workflow does not install or invoke QEMU. It checks the Multiboot2 header, ELF32 executable type, loadable segments, absence of unresolved symbols, absence of a dynamic loader/shared-library dependencies, and the BIOS boot catalog. These checks establish that a freestanding boot image was produced; they do **not** establish that the kernel has executed without a host OS. Runtime proof requires a bare-metal execution environment and a captured kernel log. GitHub-hosted Actions runners do not expose their physical machine as a bare-metal target to this workflow.

The BIOS image is compiled without `SANAD_TEST_MODE`; the test-only shutdown endpoint is therefore excluded. The kernel still contains experimental subsystems and a limited API/storage implementation, so this is a bare-metal boot experiment, not a production SANAD deployment. Do not expose it to the public internet.
