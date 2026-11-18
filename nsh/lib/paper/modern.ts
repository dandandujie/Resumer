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

/** 侧栏逐行显示的个人信息：字段、中文标签、英文标签。 */
const PERSONAL_FIELDS: [keyof PersonalInfoContent, string, string][] = [
  ['age', '年龄', 'Age'],
  ['gender', '性别', 'Gender'],
  ['politicalStatus', '政治面貌', 'Political'],
  ['ethnicity', '民族', 'Ethnicity'],
  ['hometown', '籍贯', 'Hometown'],
  ['maritalStatus', '婚姻状况', 'Marital'],
  ['yearsOfExperience', '工作年限', 'Experience'],
  ['educationLevel', '学历', 'Education'],
  ['email', '邮箱', 'Email'],
  ['phone', '电话', 'Phone'],
  ['wechat', '微信', 'WeChat'],
  ['location', '所在地', 'Location'],
  ['website', '网站', 'Website'],
  ['linkedin', '领英', 'LinkedIn'],
  ['github', 'GitHub', 'GitHub'],
];

/** 双栏模板：左侧深色栏放个人信息与 theme.sidebarTypes 指定的模块，其余在主栏。 */
export function modernTemplate(resume: Resume, options: PaperOptions): string {
  const personalInfo = resume.sections.find((s) => s.type === 'personal_info');
  const pi = (personalInfo?.content || {}) as PersonalInfoContent;
  const theme = resolveTheme(resume.themeConfig);
  const isZh = resume.language !== 'en';
  const sidebarTypes = new Set(theme.sidebarTypes);
  const shown = (s: ResumeSection) => s.visible && (options.interactive || !isSectionEmpty(s));
  const leftSections = resume.sections.filter((s) => shown(s) && sidebarTypes.has(s.type));
  const mainSections = resume.sections.filter((s) => shown(s) && s.type !== 'personal_info' && !sidebarTypes.has(s.type));
  const render = (section: ResumeSection, compact: boolean) => previewSection(section, resume.language, theme, compact, options);

  const sidebar = el(
    'div',
    { 'data-zone': 'dark', class: 'p-6 text-white', style: `background:${theme.sidebarColor}` },
    el(
      'div',
      { 'data-section-id': personalInfo?.id },
      el(
        'div',
        { 'data-modern-heading': true, 'data-section-box': options.interactive && !!personalInfo, class: 'text-center', style: `text-align:${theme.headerAlign}` },
        pi.avatar && theme.photoPosition !== 'hidden' && avatar(pi.avatar, theme.avatarStyle, 100, 'mx-auto mb-4 block ring-4 ring-white/20'),
        el('h1', { class: 'mb-1 text-2xl font-bold tracking-tight', 'data-field': 'fullName' }, inline(pi.fullName || (isZh ? '姓名' : 'Your Name'))),
        pi.jobTitle && el('p', { class: 'text-sm font-medium text-slate-300', 'data-field': 'jobTitle' }, inline(pi.jobTitle)),
      ),
      el(
        'div',
        { 'data-modern-contacts': true, class: 'mt-6 space-y-1.5 text-xs leading-relaxed text-slate-200' },
        ...PERSONAL_FIELDS.map(([key, zh, en]) => {
          const value = pi[key] as string | undefined;
          return value && el('div', { class: 'break-words' }, el('span', { class: 'opacity-60' }, `${isZh ? zh : en}${isZh ? '：' : ': '}`), inline(value, key));
        }),
        ...(pi.customLinks ?? []).map((link, index) =>
          el('div', {}, inline(link.label, `customLinks.${index}.label`), link.label && ': ', inline(link.url, `customLinks.${index}.url`)),
        ),
      ),
    ),
    el('div', { class: 'mt-8 space-y-6' }, ...leftSections.map((s) => render(s, true))),
  );

  return el(
    'div',
    { class: 'mx-auto max-w-[210mm] bg-white' },
    el(
      'div',
      { class: 'grid gap-0', style: `grid-template-columns:${theme.sidebarWidth}% ${100 - theme.sidebarWidth}%` },
      sidebar,
      el('div', { class: 'p-8' }, el('div', { class: 'space-y-6' }, ...mainSections.map((s) => render(s, false)))),
    ),
  );
}

function previewSection(section: ResumeSection, lang: string | undefined, theme: Theme, compact: boolean, options: PaperOptions): string {
  const content = section.content as any;
  const empty = !content || (isSectionEmpty(section) && options.interactive);
  return el(
    'div',
    { class: cn('relative group', compact && 'text-sm'), 'data-section-id': section.id, 'data-section-box': options.interactive, 'data-sortable': options.interactive },
    options.interactive && grip(`absolute -left-6 top-0 hidden cursor-grab p-1 ${BODY} group-hover:block active:cursor-grabbing`),
    el(
      'h3',
      { 'data-section-heading': true, class: cn('font-bold', compact ? 'text-xs mb-2 text-white/90' : `text-sm mb-3 ${BODY} border-b-2 border-zinc-300 pb-1`) },
      esc(section.title),
    ),
    empty ? emptyPlaceholder(lang, compact) : el('div', { class: compact ? 'text-white/80 space-y-2' : 'space-y-3' }, sectionContent(section, lang, theme, compact, options)),
  );
}

function sectionContent(section: ResumeSection, lang: string | undefined, theme: Theme, compact: boolean, options: PaperOptions): string {
  const content = section.content as any;
  const style = theme.dateStyle;
  const muted = (dark: string) => (compact ? dark : BODY);
  const htmlField = (text: string | undefined, className: string, field = 'description') => (text ? el('div', { class: className, 'data-field': field }, md(text)) : '');
  const highlights = (values: string[] | undefined, itemClass?: string) => bullets(values, cn('ml-4 list-disc space-y-0.5 text-xs', itemClass));

  if (section.type === 'summary') {
    return el('div', { class: `text-sm leading-relaxed ${BODY}`, 'data-field': 'text' }, md((content as SummaryContent).text || ''));
  }

  if (section.type === 'work_experience') {
    return ((content as WorkExperienceContent).items ?? [])
      .map((item) =>
        itemBox(
          item.id,
          compact ? 'space-y-0.5' : 'space-y-1',
          el(
            'div',
            { class: 'flex items-baseline justify-between' },
            el('span', { class: 'font-semibold', 'data-field': 'position' }, inline(item.position)),
            el('span', { class: cn('text-xs', muted('text-white/60')), 'data-field': 'startDate endDate' }, dateRange(item.startDate, item.endDate, Boolean(item.current), style, lang)),
          ),
          el('div', { class: cn('text-xs', muted('text-white/70')) }, inline(item.company, 'company'), item.location && ` · ${inline(item.location, 'location')}`),
          htmlField(item.description, `text-xs ${BODY}`),
          item.technologies?.length > 0 && el('div', { class: 'text-xs', 'data-field': 'technologies' }, commaList(item.technologies, 'technologies')),
          highlights(item.highlights, BODY),
        ),
      )
      .join('');
  }

  if (section.type === 'education') {
    return ((content as EducationContent).items ?? [])
      .map((item) =>
        itemBox(
          item.id,
          'space-y-0.5',
          el(
            'div',
            { class: 'flex items-baseline justify-between' },
            el('span', { class: 'font-semibold text-sm', 'data-field': 'degree' }, inline(item.degree)),
            el(
              'span',
              { class: cn('text-xs', muted('text-white/60')), 'data-field': 'startDate endDate' },
              dateRange(item.startDate, item.endDate, Boolean((item as any).current), style, lang),
            ),
          ),
          el('div', { class: cn('text-xs', muted('text-white/70')) }, inline(item.institution, 'institution'), item.field && ` · ${inline(item.field, 'field')}`),
          item.location && el('div', { class: 'text-xs', 'data-field': 'location' }, inline(item.location)),
          item.gpa && el('div', { class: 'text-xs' }, 'GPA: ', inline(item.gpa, 'gpa')),
          highlights(item.highlights),
        ),
      )
      .join('');
  }

  if (section.type === 'skills') {
    return ((content as SkillsContent).categories ?? [])
      .map((cat) =>
        el(
          'div',
          { class: 'space-y-1', 'data-item-id': cat.id },
          el('div', { class: cn('font-semibold text-xs', muted('text-white/90')), 'data-field': 'name' }, inline(cat.name)),
          el(
            'div',
            { class: cn('flex flex-wrap gap-1.5', compact && 'text-xs'), 'data-field': 'skills' },
            ...(cat.skills ?? []).map((skill, i) =>
              el('span', { class: cn('rounded px-2 py-0.5 text-xs font-medium', compact ? 'bg-white/10 text-white/80' : `bg-zinc-100 ${BODY}`) }, inline(skill, `skills.${i}`)),
            ),
          ),
        ),
      )
      .join('');
  }

  if (section.type === 'projects') {
    return ((content as ProjectsContent).items ?? [])
      .map((item) =>
        itemBox(
          item.id,
          'space-y-1',
          el(
            'div',
            { class: 'flex items-baseline justify-between gap-2' },
            el('div', { class: 'font-semibold text-sm', 'data-field': 'name' }, inline(item.name)),
            el('span', { class: 'text-xs', 'data-field': 'startDate endDate' }, dateRange(item.startDate, item.endDate, false, style, lang)),
          ),
          item.url && el('div', { class: 'text-xs', 'data-field': 'url' }, inline(item.url)),
          htmlField(item.description, `text-xs ${BODY}`),
          item.technologies?.length > 0 &&
            el(
              'div',
              { class: 'flex flex-wrap gap-1', 'data-field': 'technologies' },
              ...item.technologies.map((tech, i) => el('span', { class: `rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium ${BODY}` }, inline(tech, `technologies.${i}`))),
            ),
          highlights(item.highlights),
        ),
      )
      .join('');
  }

  if (section.type === 'languages') {
    return ((content as LanguagesContent).items ?? [])
      .map((item) =>
        itemBox(
          item.id,
          'flex items-baseline justify-between text-xs',
          el('span', { class: 'font-medium', 'data-field': 'language' }, inline(item.language)),
          el('span', { class: muted('text-white/60'), 'data-field': 'proficiency' }, inline(item.proficiency)),
          item.description && el('div', { class: 'text-xs' }, inline(item.description, 'description')),
        ),
      )
      .join('');
  }

  if (section.type === 'certifications') {
    return ((content as CertificationsContent).items ?? [])
      .map((item) =>
        itemBox(
          item.id,
          'space-y-0.5',
          el('div', { class: 'font-semibold text-sm', 'data-field': 'name' }, inline(item.name)),
          el('div', { class: cn('text-xs', muted('text-white/70')) }, inline(item.issuer, 'issuer'), item.date && ` · ${inline(formatMonth(item.date, style, lang), 'date')}`),
          item.url && el('div', { class: 'text-xs' }, inline(item.url, 'url')),
        ),
      )
      .join('');
  }

  if (section.type === 'custom') {
    return ((content as CustomContent).items ?? [])
      .map((item) =>
        itemBox(
          item.id,
          'space-y-1',
          el('div', { class: 'font-semibold text-sm', 'data-field': 'title' }, inline(item.title)),
          item.subtitle && el('div', { class: `text-xs ${BODY}`, 'data-field': 'subtitle' }, inline(item.subtitle)),
          item.date && el('div', { class: 'text-xs', 'data-field': 'date' }, inline(formatMonth(item.date, style, lang), 'date')),
          htmlField(item.description, `text-sm ${BODY}`),
        ),
      )
      .join('');
  }

  if (section.type === 'qr_codes') return qrCodes(content.items || [], options.qrSvgs);

  if (section.type === 'github') {
    return el(
      'div',
      { class: 'space-y-2' },
      ...((content as GitHubContent).items ?? []).map((repo) =>
        el(
          'div',
          { class: 'space-y-1', 'data-item-id': repo.id },
          el('div', { class: 'font-semibold text-sm' }, inline(repo.name, 'name')),
          repo.description && el('div', { class: `text-xs ${BODY}` }, inline(repo.description, 'description')),
          el(
            'div',
            { class: `flex items-center gap-3 text-[10px] ${BODY}` },
            repo.repoUrl && el('div', { class: 'text-xs' }, inline(repo.repoUrl, 'repoUrl')),
            repo.language && el('span', {}, '● ', inline(repo.language)),
            repo.stars != null && el('span', {}, `⭐ ${repo.stars}`),
          ),
        ),
      ),
    );
  }
  return '';
}
