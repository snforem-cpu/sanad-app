import { S3Client, PutBucketCorsCommand } from "@aws-sdk/client-s3";

const bucket = process.env.B2_BUCKET_NAME || "sanad-community-media";
const endpoint = process.env.B2_S3_ENDPOINT || "https://s3.eu-central-003.backblazeb2.com";
const region = process.env.B2_REGION || "eu-central-003";
const accessKeyId = process.env.B2_KEY_ID;
const secretAccessKey = process.env.B2_APPLICATION_KEY;
if (!accessKeyId || !secretAccessKey) throw new Error("Missing Backblaze credentials.");

const s3 = new S3Client({ endpoint, region, forcePathStyle: true, credentials: { accessKeyId, secretAccessKey } });
try {
  await s3.send(new PutBucketCorsCommand({
    Bucket: bucket,
    CORSConfiguration: {
      CORSRules: [{
        AllowedOrigins: ["https://snforem-cpu.github.io"],
        AllowedMethods: ["GET", "HEAD", "PUT"],
        AllowedHeaders: ["*"],
        ExposeHeaders: ["ETag"],
        MaxAgeSeconds: 3600,
      }],
    },
  }));
  console.log("Backblaze CORS configured for the SANAD GitHub Pages origin (image PUT/GET/HEAD only).");
} finally {
  s3.destroy();
}
