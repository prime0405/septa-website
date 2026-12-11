import { z } from 'zod';

export const services = [
  { id: 'ai-product-development', contact: 'AI product development', request: 'AI Product Development' },
  { id: 'traditional-product-development', contact: 'Traditional product development', request: 'Traditional Product Development' },
  { id: 'workflow-automation', contact: 'Workflow Automation', request: 'Workflow Automation' },
  { id: 'digital-transformation', contact: 'Digital Transformation', request: 'Digital Transformation' },
  { id: 'observability', contact: 'Observability & Monitoring', request: 'Observability & Monitoring' },
  { id: 'talent-solutions', contact: 'Talent Solution', request: 'Talent Solutions' },
  { id: 'other', contact: null, request: 'Other' }
];

export const roles = [
  ['sales-manager', 'Sales Manager', 'opening'],
  ['digital-marketing-specialist', 'Digital Marketing Specialist', 'opening'],
  ['ai-ml-engineering', 'AI / Machine Learning Engineering', 'interest'],
  ['backend-engineering', 'Backend Engineering', 'interest'],
  ['frontend-engineering', 'Frontend Engineering', 'interest'],
  ['full-stack-engineering', 'Full-Stack Engineering', 'interest'],
  ['data-engineering', 'Data Engineering', 'interest'],
  ['devops', 'DevOps / Platform / Observability', 'interest'],
  ['product-design', 'Product Design (UI/UX)', 'interest'],
  ['product-management', 'Product Management', 'interest'],
  ['quality-assurance', 'Quality Assurance', 'interest'],
  ['business-analysis', 'Business Analysis / Consulting', 'interest'],
  ['other', 'Something else', 'interest']
].map(([id, label, type]) => ({ id, label, type }));

const required = (max: number) => z.string().trim().min(1).max(max);
const optional = (max: number) => z.string().trim().max(max).optional();
const choice = (values: string[]) => z.enum(values);
const option = (...values: string[]) => choice(['', ...values]).optional();
const email = z.string().trim().max(254).pipe(z.email()).transform(value => {
  const at = value.lastIndexOf('@');
  return value.slice(0, at + 1) + value.slice(at + 1).toLowerCase();
});
const url = z.union([z.literal(''), z.url({ protocol: /^https?$/ })]).optional();
const contactDetails = { email, phone: optional(64) };
const controls = { consent: z.literal(true), website: z.literal('').optional(), turnstileToken: required(2048) };

export const submissionSchemas = {
  contact: z.strictObject({
    ...controls, ...contactDetails, name: required(150), company: optional(150), message: required(4000),
    service: choice(services.flatMap(({ contact }) => contact ? [contact] : []))
  }),
  'service-requests': z.strictObject({
    ...controls, ...contactDetails, service: choice(services.map(({ request }) => request)),
    relatedService: optional(4000), projectName: optional(150), problem: required(8000), description: required(8000),
    outcomes: optional(8000), technicalRequirements: optional(8000), organisation: optional(150), fullName: required(150),
    budget: option('Under $5,000', '$5,000 to $15,000', '$15,000 to $50,000', '$50,000+', 'Not sure yet'),
    timeline: option('As soon as possible', 'Within 1 month', '1 to 3 months', '3 to 6 months', 'Later / exploring'),
    stage: option('Just an idea', 'Researching options', 'Requirements defined', 'Design exists', 'Existing product to improve'),
    engagement: option('Fixed-scope project', 'Ongoing retainer', 'Dedicated team', 'Advisory / audit only', 'Not sure yet'),
    preferredContact: option('Email', 'Phone call', 'Video call', 'Whatever works best')
  }).refine(data => data.service !== 'Other' || data.relatedService, { path: ['relatedService'], message: 'Describe what you are looking for.' }),
  'careers/applications': z.strictObject({
    ...controls, name: required(150), email, role: choice(roles.map(({ label }) => label)),
    location: optional(150), portfolio: url, linkedin: url, note: required(3000),
    uploadId: z.uuid().optional()
  })
};
export type Workflow = keyof typeof submissionSchemas;

export const cvLimit = 4 * 1024 * 1024;
export const extensions = ['pdf', 'doc', 'docx', 'rtf', 'txt'] as const;
export type Extension = typeof extensions[number];
export const uploadSchema = z.strictObject({
  extension: z.enum(extensions), size: z.number().int().min(1).max(cvLimit), turnstileToken: required(2048)
});
