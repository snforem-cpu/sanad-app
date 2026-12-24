// Nhost deployment trigger: health endpoint remains unchanged.
export default function health(_req, res) {
  res.status(200).json({ ok: true, service: "sanad-api", backend: "nhost", version: "v1" });
}
