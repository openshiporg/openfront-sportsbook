import { getStorefrontBrand } from "@/features/storefront/lib/data/brand";
import { DEFAULT_STORE_LOGO_ICON } from "@/features/platform/store-settings/lib/store-logo";

/** The operator's own name and logo (Store Settings) above the staff sign-in and reset forms. */
export async function StaffBrand({ label = "Staff sign-in", compact = false }: { label?: string; compact?: boolean } = {}) {
  const brand = await getStorefrontBrand().catch(() => null);
  // Same hue rule as the storefront header, so staff see the logo customers see.
  const numeric = Number.parseFloat(brand?.logoColor ?? "0");
  const hue = Number.isFinite(numeric) ? ((numeric % 360) + 360) % 360 : 0;
  return (
    <div className={`flex min-w-0 items-center ${compact ? "gap-2" : "gap-3"}`}>
      <span
        aria-hidden="true"
        style={{ filter: `hue-rotate(${hue}deg)` }}
        dangerouslySetInnerHTML={{ __html: brand?.logoIcon || DEFAULT_STORE_LOGO_ICON }}
        className={`box-content ${compact ? "h-6 w-5" : "h-7 w-6"} shrink-0 rounded-lg bg-white px-1 py-0.5 ring-1 ring-border [&>svg]:block [&>svg]:h-full [&>svg]:w-full`}
      />
      <span className="flex min-w-0 flex-col">
        <span className={`${compact ? "truncate text-sm" : "text-lg"} font-semibold leading-tight text-foreground`}>{brand?.name || "Sportsbook"}</span>
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
      </span>
    </div>
  );
}
