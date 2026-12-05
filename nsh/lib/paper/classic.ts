import { formatMonth } from '../resume-date';
import { md } from '../resume-text';
import { resolveTheme } from '../theme-config';
import { cn } from '../utils';
import type {
  CertificationsContent,
  CustomContent,
  EducationContent,
  GitHubContent,
  LanguagesContent,
  PersonalInfoContent,
  ProjectsContent,
  Resume,
  ResumeSection,
  SkillsContent,
  SummaryContent,
  WorkExperienceContent,
} from '../../types/resume';
import { avatar, bullets, commaList, dateRange, el, emptyPlaceholder, esc, grip, inline, isSectionEmpty, itemBox, type PaperOptions, qrCodes } from './parts';

type Theme = ReturnType<typeof resolveTheme>;

const BODY = 'text-[var(--resume-body-color)]';
/** 个人信息里逐项显示的字段，顺序即版面顺序。 */
const CONTACT_FIELDS = [
  'age', 'politicalStatus', 'gender', 'ethnicity', 'hometown', 'maritalStatus', 'yearsOfExperience',
  'educationLevel', 'email', 'phone', 'wechat', 'location', 'website',
] as const;

export function classicTemplate(resume: Resume, options: PaperOptions): string {
  const personalInfo = resume.sections.find((s) => s.type === 'personal_info');
  const pi = (personalInfo?.content || {}) as PersonalInfoContent;
  const theme = resolveTheme(resume.themeConfig);
  const isZh = resume.language !== 'en';
  const sections = resume.sections.filter((s) => s.visible && s.type !== 'personal_info' && (options.interactive || !isSectionEmpty(s)));

  const contacts = [
    ...CONTACT_FIELDS.map((key) => pi[key] && el('span', { 'data-field': key }, inline(pi[key]))),
    pi.linkedin && inline(pi.linkedin, 'linkedin'),
    pi.github && inline(pi.github, 'github'),
    ...(pi.customLinks ?? []).map((link, index) =>
      el('span', {}, inline(link.label, `customLinks.${index}.label`), link.label && ': ', inline(link.url, `customLinks.${index}.url`)),
    ),
  ];

  const header = el(
    'div',
    { class: 'border-b-2 border-[var(--resume-accent-color)] pb-2', 'data-section': true, 'data-section-id': personalInfo?.id },
    el(
      'div',
      { 'data-section-box': options.interactive && !!personalInfo },
      el(
        'div',
        { class: 'flex items-center justify-center gap-4', 'data-personal-heading': true },
        pi.avatar && avatar(pi.avatar, theme.avatarStyle, 64, 'shrink-0'),
        el(
          'div',
          { class: 'text-center' },
          el('h1', { class: `text-2xl font-bold ${BODY}`, 'data-field': 'fullName' }, inline(pi.fullName || (isZh ? '姓名' : 'Your Name'))),
          pi.jobTitle && el('p', { class: `mt-1 text-lg ${BODY}`, 'data-field': 'jobTitle' }, inline(pi.jobTitle)),
        ),
      ),
      el(
        'div',
        {
          'data-personal-contacts': true,
          class: cn(`mt-2 flex flex-wrap justify-center gap-x-3 gap-y-1 text-center text-sm ${BODY}`, theme.infoLayout === 'grid' ? 'grid grid-cols-2' : 'items-center'),
        },
        ...contacts,
      ),
    ),
  );

  return el('div', { class: 'mx-auto max-w-[210mm] bg-white' }, header, ...sections.map((section) => previewSection(section, resume.language, theme, options)));
}

function previewSection(section: ResumeSection, lang: string | undefined, theme: Theme, options: PaperOptions): string {
  return el(
    'div',
    { class: 'mb-5', 'data-section': true, 'data-section-id': section.id },
    el(
      'div',
      { class: 'group/section relative', 'data-section-box': options.interactive },
      options.interactive &&
        grip(`absolute -left-7 top-1/2 -translate-y-1/2 hidden cursor-grab rounded p-1 ${BODY} hover:text-brand active:cursor-grabbing group-hover/section:flex`),
      el('h2', { 'data-section-heading': true, class: `mb-2 border-b border-zinc-300 pb-1 text-sm font-bold ${BODY}` }, esc(section.title)),
      sectionContent(section, lang, theme, options),
    ),
  );
}

const techLine = (technologies: string[] | undefined, lang?: string) =>
  technologies?.length
    ? el(
        'p',
        { class: `mt-0.5 text-xs font-medium ${BODY}`, 'data-field': 'technologies' },
        el('span', { class: `font-semibold ${BODY}` }, `${lang === 'zh' ? '技术栈' : 'Tech'}:`),
        ' ',
        commaList(technologies, 'technologies'),
      )
    : '';

const description = (text: string | undefined, className: string) => (text ? el('p', { class: className, 'data-field': 'description' }, md(text)) : '');
const highlights = (values: string[] | undefined) => bullets(values, 'mt-1 list-disc pl-4', `text-sm ${BODY}`);
const dateSpan = (range: string, className = `text-xs font-semibold ${BODY}`) => el('span', { class: className, 'data-field': 'startDate endDate' }, range);

function sectionContent(section: ResumeSection, lang: string | undefined, theme: Theme, options: PaperOptions): string {
  const content = section.content as any;
  if (!content) return '';
  if (options.interactive && isSectionEmpty(section)) return emptyPlaceholder(lang);
  const box = (itemId: string, ...children: (string | false | null | undefined)[]) => itemBox(itemId, undefined, ...children);
  const name = (value: string, field: string) => el('span', { class: `font-semibold ${BODY} text-sm`, 'data-field': field }, inline(value));
  const style = theme.dateStyle;

  if (section.type === 'summary') {
    return el('p', { class: `text-sm ${BODY} leading-relaxed`, 'data-field': 'text' }, md((content as SummaryContent).text));
  }

  if (section.type === 'work_experience') {
    const items = (content as WorkExperienceContent).items || [];
    return el(
      'div',
      { class: 'space-y-3' },
      ...items.map((item) =>
        box(
          item.id,
          el(
            'div',
            { class: 'grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-3' },
            el('div', { class: 'min-w-0' }, el('span', { class: `text-sm font-semibold ${BODY}`, 'data-field': 'position' }, inline(item.position))),
            el(
              'div',
              { class: 'min-w-0 text-center' },
              el(
                'span',
                { class: 'inline-flex flex-wrap items-baseline justify-center gap-x-1.5' },
                item.company && el('span', { class: `text-sm font-semibold ${BODY}`, 'data-field': 'company' }, inline(item.company, 'company')),
                item.location && el('span', { class: `text-xs ${BODY}`, 'data-field': 'location' }, inline(item.location)),
              ),
            ),
            el('div', { class: 'min-w-0 text-right' }, dateSpan(dateRange(item.startDate, item.endDate, item.current, style, lang))),
          ),
          description(item.description, `mt-1 text-sm ${BODY}`),
          techLine(item.technologies, lang),
          highlights(item.highlights),
        ),
      ),
    );
  }

  if (section.type === 'education') {
    const items = (content as EducationContent).items || [];
    return el(
      'div',
      { class: 'space-y-3' },
      ...items.map((item) =>
        box(
          item.id,
          el(
            'div',
            { class: 'flex items-baseline justify-between' },
            el(
              'div',
              {},
              el(
                'span',
                { class: `text-sm font-semibold ${BODY}` },
                ...(['institution', 'field', 'degree'] as const).filter((key) => item[key]).map((key, i) => el('span', {}, i > 0 && ' - ', inline(item[key], key))),
              ),
              item.location && el('span', { class: `text-sm ${BODY}` }, ' , ', inline(item.location, 'location')),
            ),
            dateSpan(dateRange(item.startDate, item.endDate, Boolean((item as any).current), style, lang)),
          ),
          item.gpa && el('p', { class: `text-sm ${BODY}` }, 'GPA: ', inline(item.gpa, 'gpa')),
          highlights(item.highlights),
        ),
      ),
    );
  }

  if (section.type === 'skills') {
    const categories = (content as SkillsContent).categories || [];
    const colon = lang !== 'en' ? '：' : ': ';
    return el(
      'div',
      { class: 'space-y-1' },
      ...categories.map((cat) =>
        el(
          'div',
          { class: 'text-sm leading-relaxed', 'data-item-id': cat.id },
          cat.name && el('span', { class: `font-semibold ${BODY}`, 'data-field': 'name' }, inline(cat.name), colon),
          el('span', { class: BODY, 'data-field': 'skills' }, commaList(cat.skills ?? [], 'skills')),
        ),
      ),
    );
  }

  if (section.type === 'projects') {
    const items = (content as ProjectsContent).items || [];
    return el(
      'div',
      { class: 'space-y-3' },
      ...items.map((item) =>
        box(
          item.id,
          el(
            'div',
            { class: 'flex items-baseline justify-between' },
            name(item.name, 'name'),
            item.startDate && dateSpan(dateRange(item.startDate, item.endDate, Boolean((item as any).current), style, lang)),
          ),
          item.url && el('div', { class: 'text-xs' }, inline(item.url, 'url')),
          description(item.description, `mt-1 text-sm ${BODY}`),
          techLine(item.technologies, lang),
          highlights(item.highlights),
        ),
      ),
    );
  }

  if (section.type === 'github') {
    const items = (content as GitHubContent).items || [];
    return el(
      'div',
      { class: 'space-y-3' },
      ...items.map((item) =>
        box(
          item.id,
          el('div', { class: 'flex items-baseline justify-between' }, name(item.name, 'name'), el('span', { class: `text-xs ${BODY}` }, item.stars?.toLocaleString())),
          item.language && el('span', { class: `text-xs ${BODY}` }, inline(item.language)),
          item.repoUrl && el('div', { class: 'text-xs' }, inline(item.repoUrl, 'repoUrl')),
          description(item.description, `mt-1 text-sm ${BODY}`),
        ),
      ),
    );
  }

  if (section.type === 'certifications') {
    const items = (content as CertificationsContent).items || [];
    return el(
      'div',
      { class: 'space-y-1' },
      ...items.map((item) =>
        box(
          item.id,
          name(item.name, 'name'),
          (item.issuer || item.date) &&
            el(
              'span',
              { class: `text-sm ${BODY}` },
              item.issuer && ` — ${inline(item.issuer, 'issuer')}`,
              item.date && ` (${inline(formatMonth(item.date, style, lang), 'date')})`,
            ),
          item.url && el('div', { class: 'text-xs' }, inline(item.url, 'url')),
        ),
      ),
    );
  }

  if (section.type === 'languages') {
    const items = (content as LanguagesContent).items || [];
    return el(
      'div',
      { class: 'space-y-1' },
      ...items.map((item) =>
        box(
          item.id,
          name(item.language, 'language'),
          el('span', { class: `text-sm ${BODY}` }, ' — ', inline(item.proficiency, 'proficiency')),
          item.description && el('div', { class: 'text-xs' }, inline(item.description, 'description')),
        ),
      ),
    );
  }

  if (section.type === 'custom') {
    const items = (content as CustomContent).items || [];
    return el(
      'div',
      { class: 'space-y-2' },
      ...items.map((item) =>
        box(
          item.id,
          el(
            'div',
            { class: 'flex items-baseline justify-between' },
            el(
              'div',
              {},
              el('span', { class: `text-sm font-semibold ${BODY}`, 'data-field': 'title' }, inline(item.title)),
              item.subtitle && el('span', { class: `text-sm ${BODY}` }, ' — ', inline(item.subtitle, 'subtitle')),
            ),
            item.date && el('span', { class: `text-xs ${BODY}`, 'data-field': 'date' }, inline(formatMonth(item.date, style, lang), 'date')),
          ),
          description(item.description, `mt-0.5 text-sm ${BODY}`),
        ),
      ),
    );
  }

  if (section.type === 'qr_codes') return qrCodes(content.items || [], options.qrSvgs);

  if (content.items) {
    return el(
      'div',
      { class: 'space-y-2' },
      ...content.items.map((item: any) =>
        box(
          item.id,
          el('span', { class: `text-sm font-medium ${BODY}` }, esc(String(item.name || item.title || item.language || ''))),
          description(item.description, `text-sm ${BODY}`),
        ),
      ),
    );
  }
  return '';
}
