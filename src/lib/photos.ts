/**
 * Case-study imagery supplied and approved by Septa's clients.
 * Client JPEGs are copied byte-for-byte from the original slide pack.
 * Editorial article imagery remains separate and uses its existing Unsplash sources.
 */
const CASE_STUDY_IMAGE = (name: string) => `/img/case-studies/${name}-clean.png`;

const BY_SUBJECT: Record<string, string> = {
  "halogen-group": CASE_STUDY_IMAGE("halogen-group-cover"),
  "ehcc-clock-in-app": CASE_STUDY_IMAGE("ehcc-cover"),
  preppod: CASE_STUDY_IMAGE("preppod-cover"),
  "septa-lms": CASE_STUDY_IMAGE("septa-lms-cover"),
  toviri: CASE_STUDY_IMAGE("toviri-cover"),
  "ai-pilot-production-gap": "https://images.unsplash.com/photo-1758876203026-99a024dc43b9?auto=format&fit=crop&w=1400&q=82",
  "automation-that-survives": "https://images.unsplash.com/photo-1604933762161-67313106146c?auto=format&fit=crop&w=1400&q=82",
  "legacy-system-questions": "https://images.unsplash.com/photo-1522071820081-009f0129c71c?auto=format&fit=crop&w=1400&q=82",
  "slos-that-mean-something": "https://images.unsplash.com/photo-1755882296306-1598974ecde3?auto=format&fit=crop&w=1400&q=82",
  "maintainability-is-a-product-decision": "https://images.unsplash.com/photo-1759984782632-732eea46df77?auto=format&fit=crop&w=1400&q=82",
  "buying-technology-advice": "https://images.unsplash.com/photo-1739300293091-6e187cdf4b2c?auto=format&fit=crop&w=1400&q=82",
};

export function photoFor(key: string): string {
  return BY_SUBJECT[key] ?? "/img/work/product-delivery.webp";
}

export type CaseStudySlide = {
  src: string;
  alt: string;
  eyebrow: string;
  heading: string;
  caption: string;
};

export type CaseStudyVisual = {
  photo?: string;
  photoAlt?: string;
  logo?: string;
  logoAlt?: string;
  surface: "light" | "pearl";
  fit?: "cover" | "contain";
  logoPlacement?: "badge" | "center";
  slides: CaseStudySlide[];
};

const CASE_STUDY_VISUALS: Record<string, CaseStudyVisual> = {
  "halogen-group": {
    photo: CASE_STUDY_IMAGE("halogen-group-cover"),
    photoAlt: "Original Halogen Group Use Case cover slide",
    logo: "/partners/color/halogen-group.svg",
    logoAlt: "Halogen Group logo",
    surface: "light",
    fit: "contain",
    logoPlacement: "badge",
    slides: [
      {
        src: CASE_STUDY_IMAGE("halogen-group-overview-challenge-solution"),
        alt: "Original Halogen Group overview, challenge and solution slide",
        eyebrow: "Project context",
        heading: "The need, the challenge and the response",
        caption: "The original client-provided project context slide.",
      },
      {
        src: CASE_STUDY_IMAGE("halogen-group-website-showcase"),
        alt: "Original Halogen Group responsive website showcase across devices",
        eyebrow: "The experience",
        heading: "A connected digital front door",
        caption: "The original responsive website and client experience showcase.",
      },
    ],
  },
  preppod: {
    photo: CASE_STUDY_IMAGE("preppod-cover"),
    photoAlt: "Original Preppod Adaptive Learning App Use Case cover slide",
    logo: "/partners/color/preppod.svg",
    logoAlt: "Preppod logo",
    surface: "light",
    fit: "contain",
    logoPlacement: "badge",
    slides: [
      {
        src: CASE_STUDY_IMAGE("preppod-overview-challenge-solution"),
        alt: "Original Preppod overview, challenge and solution slide",
        eyebrow: "Project context",
        heading: "Learning shaped around every learner",
        caption: "The original project overview, challenge and solution.",
      },
      {
        src: CASE_STUDY_IMAGE("preppod-product-developed"),
        alt: "Original Preppod product-developed features slide",
        eyebrow: "What we delivered",
        heading: "The platform in practice",
        caption: "The original product-developed slide.",
      },
      {
        src: CASE_STUDY_IMAGE("preppod-learning-platform"),
        alt: "Original Preppod learning platform interface showcase",
        eyebrow: "The experience",
        heading: "A learning experience across devices",
        caption: "The original Preppod learner platform and interface showcase.",
      },
    ],
  },
  toviri: {
    photo: CASE_STUDY_IMAGE("toviri-cover"),
    photoAlt: "Original TOVIRI Travel Assistant Platform Use Case cover with two phone mockups",
    logo: "/partners/color/toviri-uk.svg",
    logoAlt: "TOVIRI logo",
    surface: "light",
    fit: "contain",
    slides: [
      {
        src: CASE_STUDY_IMAGE("toviri-overview-challenge-solution"),
        alt: "Original TOVIRI overview, challenge, solution and technology slide",
        eyebrow: "Project context",
        heading: "The journey, the challenge and the response",
        caption: "The original TOVIRI overview, challenge, solution and technology slide.",
      },
      {
        src: CASE_STUDY_IMAGE("toviri-product-developed"),
        alt: "Original TOVIRI product-developed features with two phone mockups",
        eyebrow: "What we delivered",
        heading: "The tools that support each journey",
        caption: "The original TOVIRI product-developed slide.",
      },
      {
        src: CASE_STUDY_IMAGE("toviri-product-showcase"),
        alt: "Original TOVIRI product showcase across desktop, tablet and mobile",
        eyebrow: "The experience",
        heading: "A travel companion across screens",
        caption: "The original multi-device TOVIRI product showcase.",
      },
    ],
  },
  "septa-lms": {
    photo: CASE_STUDY_IMAGE("septa-lms-cover"),
    photoAlt: "Original Septa LMS Use Case cover with laptop and mobile product mockups",
    logo: "https://www.septasoftware.com/assets/logo-light-1.svg",
    logoAlt: "Septa Software logo",
    surface: "light",
    fit: "contain",
    slides: [
      {
        src: CASE_STUDY_IMAGE("septa-lms-overview-challenge-solution"),
        alt: "Original Septa LMS overview, challenge and solution slide",
        eyebrow: "Project context",
        heading: "A learning environment built for progress",
        caption: "The original Septa LMS overview, challenge and solution.",
      },
      {
        src: CASE_STUDY_IMAGE("septa-lms-product-developed"),
        alt: "Original Septa LMS product-developed features and laptop interface",
        eyebrow: "What we delivered",
        heading: "The tools behind the learning journey",
        caption: "The original Septa LMS product-developed slide.",
      },
      {
        src: CASE_STUDY_IMAGE("septa-lms-platform-showcase"),
        alt: "Original Septa LMS platform shown across desktop, tablet and mobile",
        eyebrow: "The experience",
        heading: "One platform, multiple learning touchpoints",
        caption: "The original multi-device LMS platform showcase.",
      },
    ],
  },
  "ehcc-clock-in-app": {
    photo: CASE_STUDY_IMAGE("ehcc-cover"),
    photoAlt: "Original EHCC Clock-In App Use Case cover with mobile attendance interface",
    surface: "light",
    fit: "contain",
    slides: [
      {
        src: CASE_STUDY_IMAGE("ehcc-overview-challenge-solution"),
        alt: "Original EHCC Clock-In App overview, challenge and solution slide",
        eyebrow: "Project context",
        heading: "A clearer view of attendance and participation",
        caption: "The original EHCC overview, challenge and solution slide.",
      },
      {
        src: CASE_STUDY_IMAGE("ehcc-product-developed"),
        alt: "Original EHCC Clock-In App developed features and device mockups",
        eyebrow: "What we delivered",
        heading: "The tools that support the community",
        caption: "The original EHCC product-developed slide.",
      },
      {
        src: CASE_STUDY_IMAGE("ehcc-interface-showcase"),
        alt: "Original EHCC Clock-In App interface shown across desktop, tablet and mobile",
        eyebrow: "The experience",
        heading: "A connected experience across devices",
        caption: "The original multi-device attendance platform showcase.",
      },
    ],
  },
};

const FALLBACK: CaseStudyVisual = { surface: "light", fit: "contain", slides: [] };

export function caseStudyVisualFor(key: string): CaseStudyVisual {
  return CASE_STUDY_VISUALS[key] ?? FALLBACK;
}
