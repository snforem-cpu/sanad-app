# Experiment 72D — hardware entropy gate

This experiment probes CPU-advertised RDSEED/RDRAND support and obtains bytes directly from the hardware instruction with bounded retries. It prefers RDSEED and falls back to RDRAND only when CPUID reports support. If no supported instruction is available or the instruction repeatedly fails, it returns an error and clears the output buffer.

This is a prerequisite probe, not a complete entropy pool or proof of production-grade randomness. It does not claim that every physical CPU exposes these instructions, that virtualized hardware exposes them, or that a VM configuration accurately models a production entropy source. The production kernel must keep a fail-closed policy and combine/assess available entropy sources before enabling TLS.
