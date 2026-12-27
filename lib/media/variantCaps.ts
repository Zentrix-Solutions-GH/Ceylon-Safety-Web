// Byte caps for resized image copies (content design 14.1). The one source for the
// browser resizer and both upload actions, so no server imports here.
// Narrow images are stored at their original width and use the 480 px cap.
export const maxBytesForWidth = (width: number) => (width <= 480 ? 120 : 400) * 1024;
