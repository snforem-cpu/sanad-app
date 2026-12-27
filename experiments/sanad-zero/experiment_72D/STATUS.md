# Experiment 72D status

- CPUID capability detection for RDSEED and RDRAND: PASS.
- Bounded hardware instruction retries: PASS.
- Fail-closed behavior when no supported instruction is exposed: PASS.
- Host strict compiler and entropy API test: PASS.
- QEMU `-cpu max` guest entropy generation: PASS.
- QEMU `-cpu qemu32` unsupported-instruction fail-closed test: PASS.
- Successful workflow: https://github.com/snforem-cpu/sanad-app/actions/runs/51939752018

This validates the tested virtual CPU profiles only. It is not a complete entropy pool or production security certification. The live guest TLS handshake still must consume this source through Mbed TLS and fail closed when entropy is unavailable.
