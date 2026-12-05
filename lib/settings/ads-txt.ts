import "server-only";
import fs from "fs";
import path from "path";

export function adsTxtMatchesClientId(
  clientId: string | null
): "match" | "mismatch" | "file-empty" {
  let content: string;
  try {
    content = fs.readFileSync(
      path.join(process.cwd(), "public", "ads.txt"),
      "utf-8"
    );
  } catch {
    return "file-empty"; // EC5: missing file
  }

  if (!content.trim()) return "file-empty";

  if (!clientId) return "mismatch";

  // Extract pub-DIGITS from stored ca-pub-DIGITS clientId
  const pubIdMatch = clientId.match(/^ca-(pub-\d+)$/);
  if (!pubIdMatch) return "mismatch";
  const pubId = pubIdMatch[1]; // e.g. "pub-1234567890"

  return content.includes(pubId) ? "match" : "mismatch";
}
