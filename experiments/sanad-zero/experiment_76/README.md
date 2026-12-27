# Experiment 76 — File-backed restart proof (hosted CI only)

This experiment adds a POSIX file-backed implementation of the two-slot continuity backend for validation.

It runs a writer process to commit a capsule, exits that process, then starts a separate reader process to load and replay the capsule from the same filesystem paths. The CI job verifies generation, restored bytes, replay sequence, and the operation ID.

Scope and limits:
- This is evidence of persistence across process termination on the GitHub Actions runner filesystem.
- The runner and its filesystem are temporary hosted compute/storage resources.
- This is NOT proof of service survival after the runner is destroyed, permanent hosting, zero-host execution, zero-compute operation, or a distributed network.
- The POSIX adapter is a test/host adapter, not a freestanding kernel driver.
