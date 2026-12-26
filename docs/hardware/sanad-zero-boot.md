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

## Evidence boundary

A successful workflow proves that the image was built and its BIOS boot catalog and Multiboot2 kernel header were inspected. It does **not** prove that a physical PC has booted it. That final claim requires a captured log or witnessed result from an actual machine. No physical machine is attached to this GitHub build runner.

The kernel currently uses `SANAD_TEST_MODE=1` for this experiment; do not treat this image as a production SANAD service or expose it to the public internet.
