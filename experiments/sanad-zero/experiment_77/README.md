# Experiment 77 — Block-device continuity backend

Implements the continuity store's two-slot backend on top of SANAD's existing block-device interface. The adapter writes payload sectors first and publishes a checksummed metadata sector last; reads verify metadata and payload CRC before returning a capsule.

This is designed to connect to a real block device such as the kernel's ATA-backed device. The current automated test uses a memory-backed block-device simulator and proves layout, bounds, CRC validation, and backend API behavior only. It does not prove real ATA hardware persistence or any zero-compute / zero-host claim.
