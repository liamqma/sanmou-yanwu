export async function copyImageToClipboard(
  png: Blob | Promise<Blob>
): Promise<boolean> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.clipboard?.write ||
    typeof ClipboardItem === 'undefined'
  ) {
    return false;
  }

  try {
    const item = new ClipboardItem({ 'image/png': Promise.resolve(png) });
    await navigator.clipboard.write([item]);
    return true;
  } catch {
    return false;
  }
}
