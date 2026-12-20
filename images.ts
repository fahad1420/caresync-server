import sharp from "sharp";
import { check } from "./auth.js";
import { z } from "zod";
export async function cleanImage(value: unknown, size: number) {
  const data = z
    .string()
    .max(1400000)
    .regex(/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/)
    .parse(value);
  const input = Buffer.from(data.split(",")[1], "base64");
  const signature = data.startsWith("data:image/png;")
    ? "89504e470d0a1a0a"
    : "ffd8ff";
  check(
    input.subarray(0, signature.length / 2).toString("hex") === signature,
    400,
    "Invalid image",
  );
  const output = await sharp(input, {
    limitInputPixels: 12000000,
    failOn: "warning",
  })
    .rotate()
    .resize(size, size, { fit: "inside", withoutEnlargement: true })
    .flatten({ background: "white" })
    .jpeg({ quality: 88 })
    .toBuffer()
    .catch(() => null);
  check(output, 400, "Unable to process image");
  return output.toString("base64");
}
