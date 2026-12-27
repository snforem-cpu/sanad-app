# Experiment 72E — RTC time gate

This stage reads the CMOS RTC in a bounded, fail-closed manner and supplies a UTC epoch/time conversion for Mbed TLS certificate-validity checks. Invalid RTC status, unstable snapshots, malformed fields, or out-of-range years cause failure; the TLS client must refuse certificate verification when time cannot be established.

A local virtual RTC is suitable for deterministic CI tests only. Production certificate validation still needs a trustworthy clock source and protection against clock rollback/tampering.
