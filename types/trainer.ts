// S-108: Trainer and activity image types for the Contact Coach page.

export interface Trainer {
  id: string;
  name: string;
  position: string;
  slug: string;
  bio: string | null;
  photo_key: string | null;
  phone: string | null;
  email: string | null;
  whatsapp_number: string | null;
  qualifications: string | null;
  experience: string | null;
  order_index: number | null;
  is_active: boolean;
}

export interface ActivityImage {
  id: string;
  image_key: string;
  caption: string | null;
  alt_text: string;
  order_index: number | null;
  is_active: boolean;
}
