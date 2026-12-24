import type { Metadata } from "next";
import Link from "next/link";
import { ROUTES } from "@/config/routes";
import { siteConfig } from "@/config/site";

export const metadata: Metadata = {
  alternates: { canonical: ROUTES.home },
};

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: siteConfig.name,
  description: siteConfig.description,
  url: siteConfig.url,
  inLanguage: "vi",
};

export default function HomePage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-start justify-center gap-6 px-6 py-16">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c"),
        }}
      />
      <h1 className="text-4xl font-semibold tracking-tight">
        {siteConfig.name}
      </h1>
      <p className="text-lg opacity-70">{siteConfig.description}</p>
      <Link
        href={ROUTES.login}
        className="rounded-md bg-foreground px-5 py-2.5 font-medium text-background hover:opacity-90"
      >
        Đăng nhập
      </Link>
    </main>
  );
}
