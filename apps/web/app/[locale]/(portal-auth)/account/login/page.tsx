import { localeFromSegment, URL_SEGMENT } from "@beam/core/i18n";
import { Alert, AlertDescription } from "@beam/ui";
import { safeReturnTo } from "@/lib/auth";
import { portalLoginLabels, translator } from "@/lib/i18n";
import { AuthFrame } from "@/modules/platform/ui/auth-frame";
import { DevDemoLogin } from "@/modules/platform/ui/dev-demo-login";
import { GoogleSignIn } from "@/modules/platform/ui/google-sign-in";
import { PortalLoginForm } from "@/modules/platform/ui/login-form";

/** `/[locale]/account/login`: Google, a magic link by email (PL-11), or the optional password (PL-13). `?error=` comes from Auth.js. */
export default async function PortalLoginPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ returnTo?: string; error?: string }> }) {
  const { locale: seg } = await params;
  const { returnTo, error } = await searchParams;
  const locale = localeFromSegment(seg) ?? "nl-BE";
  const tr = translator(locale);
  const target = returnTo ? safeReturnTo(returnTo, `/${URL_SEGMENT[locale]}/account`) : undefined;
  return (
    <AuthFrame tagline={tr("site.public.brand.tagline")} homeHref={`/${URL_SEGMENT[locale]}`}>
      <header className="grid gap-2">
        <h1 className="font-display text-4xl">{tr("platform.portal_login.title")}</h1>
        <p className="text-muted-foreground">{tr("platform.portal_login.intro")}</p>
      </header>
      {error ? (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{tr("platform.portal_login.google_failed")}</AlertDescription>
        </Alert>
      ) : null}
      <GoogleSignIn next={target ?? `/${URL_SEGMENT[locale]}/account`} labels={{ google: tr("platform.portal_login.google"), or: tr("platform.portal_login.or") }} />
      <PortalLoginForm labels={portalLoginLabels(tr, locale)} locale={locale} seg={URL_SEGMENT[locale]} {...(target ? { returnTo: target } : {})} />
      <DevDemoLogin next={target ?? `/${URL_SEGMENT[locale]}/account`} />
    </AuthFrame>
  );
}
