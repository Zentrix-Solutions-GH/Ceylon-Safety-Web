/**
 * Server component wrapper — fetches the whatsapp_number public setting
 * and renders the client WhatsAppButton. Mounted once in the public layout (AC6).
 */
import { getPublicSettings } from "@/lib/settings/public";
import WhatsAppButton from "@/components/shared/WhatsAppButton";

export default async function WhatsAppButtonServer() {
  try {
    const settings = await getPublicSettings();
    const number = typeof settings["whatsapp_number"] === "string" ? settings["whatsapp_number"] : null;
    return <WhatsAppButton whatsappNumber={number} />;
  } catch {
    return null;
  }
}
