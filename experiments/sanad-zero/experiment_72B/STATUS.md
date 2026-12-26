# Experiment 72B execution status

The workflow is committed on this branch. This file intentionally triggers the 72B validation workflow after the workflow definition is present.

Retry after pinning Mbed TLS source to the exact commit SHA.


72B freestanding profile retry: custom Mbed TLS config disables POSIX sockets, filesystem I/O and default wall-clock hooks; routes allocation through explicit SANAD allocator callbacks. This remains a build audit, not a guest TLS claim.

Retry: disabled filesystem-backed PSA ITS module, which requires POSIX file I/O.

Retry: freestanding Mbed TLS configuration now explicitly includes standard fixed-width and size types for its third-party crypto modules.

Retry: mapped Mbed TLS printf/snprintf to SANAD platform callbacks instead of implicit libc declarations.

Retry: declared SANAD allocator callback ABI before Mbed TLS translation units consume allocator macros.

Retry: disabled PSA persistent key storage because SANAD has not yet implemented the PSA Internal Trusted Storage API; persistent key storage will require a real disk-backed implementation, not a fake shim.


Next validation adds a relocatable whole-archive link of the TLS/X.509/crypto libraries and an API probe; the gate rejects POSIX sockets, host clocks, filesystem and libc allocation/formatting dependencies.

Rerun after removing duplicated YAML tail from the validation workflow.

Retry: disabled Mbed TLS host timing and built-in host entropy providers; added per-archive provenance tracing for any remaining OS-only symbols.

Workflow rewritten cleanly to remove malformed duplicate YAML sections; rerunning full build and relocatable link.

Retry: Mbed TLS secure zeroization is now delegated to the kernel ABI; the RSA self-test-only fallback RNG is changed to fail closed rather than call libc rand().

72B2 now links the freestanding Mbed TLS archives into the actual 32-bit guest image, provides a bounded kernel-owned allocator and zeroization callback, then runs TLS context/config/hostname initialization inside QEMU before the existing outbound TCP regression. The RNG callback remains fail-closed; no handshake is attempted yet.

Fix: moved the guest ELF/log paths into the Actions artifact manifest so they no longer execute as shell commands. Re-running the in-guest link stage.

Rerun after removing the last misplaced guest log path from the shell step.

Guest link and ELF validation passed; QEMU did not reach the host TCP test endpoint. Added serial-log capture immediately after the TLS init window to isolate whether the guest hangs or fails during initialization.

Boot diagnostic fix: launch the already validated Multiboot2 ELF directly with QEMU -kernel (rather than relying on the GRUB ISO boot path), and capture QEMU guest errors alongside serial output.

QEMU diagnosis: its direct -kernel loader does not accept this Multiboot2 ELF (requires a PVH note). Restored the GRUB Multiboot2 boot path and enabled GRUB serial console output so bootloader/kernel failures are visible.

Next diagnostic run preserves artifacts even on failure and records CPU reset/interrupt traces to identify why the GRUB/Multiboot2 guest does not reach its serial entry marker.

Boot isolation: restored the known-good minimal GRUB menu and instrumented the Multiboot2 entry assembly with serial markers before GDT setup and immediately before kernel_main. This will distinguish bootloader hang from kernel entry/init failure.

Fixed malformed boot.S instrumentation by replacing the file with a clean Multiboot2 entry, unique GDT/stack symbols, and two COM1 markers (entry and pre-kernel_main). Re-running the compile and guest boot test.

Root cause identified and corrected: the GRUB ISO was built with /tmp/sanad72b/boot as its root while grub.cfg referenced /boot/kernel.elf, so the kernel and GRUB config were one directory level misplaced. Build ISO from /tmp/sanad72b so both paths resolve correctly.
