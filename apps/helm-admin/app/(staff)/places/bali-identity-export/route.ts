import { NextResponse } from "next/server";
import { createAuthedHelmClient } from "../../../../lib/api/helm-client";
import { requireStaff } from "../../../../lib/auth/require-staff";

export async function GET() {
  const { accessToken } = await requireStaff();
  const client = createAuthedHelmClient(accessToken);
  const payload = await client.adminExportBaliCatalogIdentity();
  return new NextResponse(JSON.stringify(payload, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition":
        'attachment; filename="bali-catalog-identity-export.json"',
      "Cache-Control": "no-store",
    },
  });
}
