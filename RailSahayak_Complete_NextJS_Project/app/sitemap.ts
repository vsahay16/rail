import {pairs} from "@/lib/route-pairs";
import { seoRolloutCopy, seoRolloutDate } from "@/lib/seo-rollout";
import { seoChangedPaths, seoMetadataDate } from "@/lib/seo-metadata-batch";
import type { MetadataRoute } from "next";
import { contentPages } from "@/lib/content-registry";
import { guides } from "@/lib/guide-registry";
import { toolConfigs } from "@/lib/tool-registry";
import { siteUrl, localizedAlternates } from "@/lib/seo";
import { contentRevision, updatedPaths } from "@/lib/content-updates";

export default function sitemap(): MetadataRoute.Sitemap {
  const paths = ["","/routes","/bus-refund-calculator",...pairs.map(r=>"/routes/"+r.slug), "/train-vs-bus", "/bus-search", "/live-train-map", "/connecting-trains", "/tools", "/dashboard", "/guides", "/pnr-status", ...toolConfigs.map(tool => `/${tool.slug}`), ...guides.map(guide => `/guides/${guide.slug}`), ...contentPages.map(page => `/${page.slug}`)];
  return [...new Set(paths)].flatMap(path => {
    const languages = localizedAlternates(path || "/").languages as Record<string, string>;
    const calculatorUpdated = ["/coach-layout", "/seat-berth-finder", "/refund-calculator", "/cancellation-deadline-calculator", "/chart-preparation-calculator"].includes(path);
    const guideDate = guides.find(guide => path === `/guides/${guide.slug}`)?.updated;
    const releaseUpdated = ["/about","/blog","/guides","/trains-between-stations","/coach-layout","/coach-position","/seat-berth-finder","/privacy","/connecting-trains","/seat-availability","/chart-preparation-calculator"].includes(path);
    const shared = { alternates: { languages }, ...((seoChangedPaths.has(path) || releaseUpdated || calculatorUpdated || updatedPaths.has(path) || !!guideDate) ? { lastModified: seoChangedPaths.has(path) ? seoMetadataDate : releaseUpdated ? "2026-10-22" : calculatorUpdated ? "2026-10-13" : path === "/guides" ? "2026-10-15" : guideDate ?? contentRevision } : {}) };
    return [{ url: `${siteUrl}${path || "/"}`, ...shared, ...(seoRolloutCopy[path || "/"] ? { lastModified: seoRolloutDate } : {}) }, { url: `${siteUrl}/hi${path}`, ...shared, ...(seoRolloutCopy[`/hi${path}`] ? { lastModified: seoRolloutDate } : {}) }];
  });
}


