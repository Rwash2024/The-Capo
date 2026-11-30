// A player's own picture: cut to a square and shrunk on the phone before anything is sent.
// Drawing it again also drops what the camera wrote inside the file (place, device, date).
const SIDE = 160, LIMIT = 40960;

export async function shrinkPhoto(file) {
  if (!file || !file.type.startsWith("image/")) throw new Error("اختار صورة.");
  // createImageBitmap reads the file directly and turns phone pictures the right way up
  const img = await createImageBitmap(file, { imageOrientation: "from-image" })
    .catch(() => { throw new Error("معرفناش نفتح الصورة دي. جرّب صورة JPG أو PNG."); });
  const side = Math.min(img.width, img.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIDE;
  const pen = canvas.getContext("2d");
  pen.fillStyle = "#000";
  pen.fillRect(0, 0, SIDE, SIDE);
  // the middle square; a tall picture keeps a little more of the top, where faces are
  pen.drawImage(img, (img.width - side) / 2, (img.height - side) * 0.3, side, side, 0, 0, SIDE, SIDE);
  img.close();
  for (let quality = 0.85; quality >= 0.35; quality -= 0.1) {
    const blob = await new Promise((done) => canvas.toBlob(done, "image/jpeg", quality));
    if (blob && blob.size <= LIMIT) return blob;
  }
  throw new Error("الصورة دي مش راضية تصغر. جرّب واحدة تانية.");
}
