import type { Application, MockInterview } from '../stores/journal-store';
import type { KnowledgeGraphData } from './api';
import type { Resume } from '../types/resume';

export interface GraphNodeDatum {
  id: string;
  title: string;
  type: string;
  href?: string;
  x?: number;
  y?: number;
}

export interface GraphLinkDatum {
  source: string | GraphNodeDatum;
  target: string | GraphNodeDatum;
  type: string;
}

const COMPANY_SUFFIXES = ['有限责任公司', '股份有限公司', '有限公司', '股份', '集团', '科技', '公司'];

export function normalizeCompany(value: string): string {
  let normalized = value.replace(/\s+/gu, '');
  let previous = '';
  while (normalized !== previous) {
    previous = normalized;
    normalized = normalized.replace(new RegExp(`(${COMPANY_SUFFIXES.join('|')})$`, 'u'), '');
  }
  return normalized.toLowerCase();
}

export interface GraphFallbackLabels {
  application: string;
  interview: string;
  mockInterview: string;
}

/** 无标题节点的兜底文案由调用方按当前语言传入，纯函数本身不依赖 i18n。 */
export function mergeKnowledgeGraph(
  graph: KnowledgeGraphData,
  applications: Application[],
  mocks: MockInterview[],
  resumes: Resume[],
  labels: GraphFallbackLabels,
): { nodes: GraphNodeDatum[]; edges: GraphLinkDatum[] } {
  const nodes: GraphNodeDatum[] = graph.nodes.map((node) => ({
    id: node.id,
    title: node.title || node.id,
    type: node.type,
  }));
  const edges: GraphLinkDatum[] = graph.edges.map((edge) => ({ ...edge }));
  const companyPages = nodes.filter((node) => node.type === 'company');
  const rolePages = nodes.filter((node) => node.type === 'role');
  const addNode = (node: GraphNodeDatum) => {
    if (!nodes.some((item) => item.id === node.id)) nodes.push(node);
  };
  const addEdge = (source: string, target: string, type: string) => {
    if (!edges.some((edge) => edge.source === source && edge.target === target && edge.type === type)) {
      edges.push({ source, target, type });
    }
  };
  resumes.forEach((resume) => addNode({ id: `resume:${resume.id}`, title: resume.title, type: 'resume' }));
  applications.forEach((application) => {
    const applicationId = `application:${application.id}`;
    addNode({
      id: applicationId,
      title: [application.company, application.role].filter(Boolean).join(' · ') || labels.application,
      type: 'application',
    });
    if (application.resumeId) addEdge(applicationId, `resume:${application.resumeId}`, 'application→resume');
    const company = companyPages.find((page) => normalizeCompany(page.title) === normalizeCompany(application.company));
    if (company) addEdge(applicationId, company.id, 'application→company');
    const role = rolePages.find((page) => normalizeCompany(page.title) === normalizeCompany(application.role));
    if (role) addEdge(applicationId, role.id, 'application→role');
    application.interviews.forEach((interview) => {
      const interviewId = `interview:${application.id}:${interview.id}`;
      addNode({ id: interviewId, title: interview.round || labels.interview, type: 'interview' });
      addEdge(interviewId, applicationId, 'interview→application');
    });
  });
  mocks.forEach((mock) => {
    const mockId = `mock:${mock.id}`;
    addNode({ id: mockId, title: `${mock.company} ${mock.role}`.trim() || labels.mockInterview, type: 'interview' });
    if (mock.applicationId) addEdge(mockId, `application:${mock.applicationId}`, 'interview→application');
  });
  return { nodes, edges };
}
