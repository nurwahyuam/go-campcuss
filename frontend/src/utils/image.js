const MAX_BYTES = 280_000 // the server accepts 300 KB

/** Downscale a picked image to a PNG (or JPEG if PNG is too big) data URL, on a white background. */
export async function toDataUrl(file, maxSide = 720) {
  const bmp = await createImageBitmap(file)
  const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k)
  const g = c.getContext('2d')
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height)
  g.drawImage(bmp, 0, 0, c.width, c.height)
  const size = (u) => Math.floor(((u.length - u.indexOf(',') - 1) * 3) / 4)
  let url = c.toDataURL('image/png')
  if (size(url) > MAX_BYTES) url = c.toDataURL('image/jpeg', 0.9)
  if (size(url) > MAX_BYTES) url = c.toDataURL('image/jpeg', 0.7)
  if (size(url) > MAX_BYTES) throw new Error('Gambar terlalu besar. Pakai gambar yang lebih kecil.')
  return url
}
