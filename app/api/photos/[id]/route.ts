import { isUuid } from "@/lib/api-utils";
import { personAccess } from "@/lib/person-access";
import { supabaseRest } from "@/lib/supabase-rest";
import { readImage } from "@/lib/uploads";

// Serves a stored photo to anyone allowed to open the owner's profile.
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!isUuid(id)) return new Response(null, { status: 404 });
  const lookup = await supabaseRest(`person_photos?select=owner_type,owner_id,file_name,mime_type&id=eq.${id}&limit=1`);
  if (!lookup.ok) return new Response(null, { status: 503 });
  const [photo] = await lookup.json() as Array<{ owner_type: string; owner_id: string; file_name: string; mime_type: string }>;
  if (!photo) return new Response(null, { status: 404 });
  const { response } = await personAccess(request, photo.owner_type, photo.owner_id);
  if (response) return new Response(null, { status: response.status });
  try {
    const bytes = await readImage(photo.file_name);
    return new Response(new Uint8Array(bytes), {
      headers: { "Content-Type": photo.mime_type, "Cache-Control": "private, max-age=604800, immutable", "X-Content-Type-Options": "nosniff" },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}
