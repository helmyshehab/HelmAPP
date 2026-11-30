"use server";

import { revalidatePath } from "next/cache";
import { catalogRateRequest } from "../../lib/api/demo-rates";
import { requireStaff } from "../../lib/auth/require-staff";
import { isAdminPrincipal } from "../../lib/auth/staff";

export async function saveDemoRate(
  kind: "place" | "flight",
  key: string,
  _previous: string | null,
  form: FormData,
): Promise<string> {
  const { me, accessToken } = await requireStaff();
  if (!isAdminPrincipal(me)) return "Administrator access is required.";
  const raw = form.get("amountEgp");
  if (typeof raw !== "string" || !/^\d+$/.test(raw) || Number(raw) > 1000000) {
    return "Enter a whole EGP amount between 0 and 1,000,000.";
  }
  const id = encodeURIComponent(key);
  const path = kind === "place" ? `places/${id}/demo-rate` : `demo-flight-rates/${id}`;
  try {
    await catalogRateRequest(accessToken, path, Number(raw));
    revalidatePath(kind === "place" ? "/places/[slug]" : "/pricing", "page");
    return "Demo rate saved.";
  } catch {
    return "Could not save the demo rate. Try again.";
  }
}
