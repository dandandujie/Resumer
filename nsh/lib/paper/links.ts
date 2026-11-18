import type { CertificationsContent, GitHubContent, PersonalInfoContent, ProjectsContent, QrCodeItem, ResumeSection } from '../../types/resume';
import { plainText } from '../resume-text';

/** 补全协议头；二维码与链接检测都以它为准。 */
export function normalizeUrl(url: string): string {
  const trimmed = plainText(url).trim();
  if (!trimmed || /^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export function isValidQrUrl(value: string): boolean {
  if (!plainText(value).trim()) return false;
  try {
    const url = new URL(normalizeUrl(value));
    return (
      ['http:', 'https:'].includes(url.protocol) &&
      (url.hostname === 'localhost' || /\.\w{2,}$/.test(url.hostname) || /^\d{1,3}(\.\d{1,3}){3}$/.test(url.hostname))
    );
  } catch {
    return false;
  }
}

/** 从简历各模块里找出适合做成二维码的链接（个人主页、项目、仓库、证书），按地址去重。 */
export function extractUrlsFromResume(sections: ResumeSection[]): QrCodeItem[] {
  const found: { label: string; url: string }[] = [];
  const add = (label: string, url: string | undefined) => {
    if (url) found.push({ label, url: normalizeUrl(url) });
  };

  const personal = sections.find((s) => s.type === 'personal_info')?.content as PersonalInfoContent | undefined;
  if (personal) {
    add('Website', personal.website);
    add('GitHub', personal.github);
    add('LinkedIn', personal.linkedin);
    for (const link of personal.customLinks ?? []) add(link.label || 'Link', link.url);
  }
  const visible = (type: string) => sections.filter((s) => s.type === type && s.visible);
  for (const s of visible('projects')) for (const item of (s.content as ProjectsContent).items || []) add(item.name || 'Project', item.url);
  for (const s of visible('github')) for (const item of (s.content as GitHubContent).items || []) add(item.name || 'Repo', item.repoUrl);
  for (const s of visible('certifications')) for (const item of (s.content as CertificationsContent).items || []) add(item.name || 'Cert', item.url);

  const seen = new Set<string>();
  return found
    .filter((item) => {
      const key = item.url.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((item, index) => ({ id: `auto-${index}`, ...item }));
}
