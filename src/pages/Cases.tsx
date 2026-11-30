import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, Globe2, MoveUpRight } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useCases, type UseCase } from "../data/useCases";
import { paths } from "../lib/paths";
import { caseStudyVisualFor } from "../lib/photos";
import { usePageMeta } from "../lib/usePageMeta";
import AnimatedCaseBackdrop from "../components/ui/AnimatedCaseBackdrop";
import ScrollReveal from "../components/ui/ScrollReveal";

const headlinePhrases = ["real needs", "big ideas", "smart tools", "bold work", "real impact"];

const summaries: Record<string, string> = {
  "halogen-group":
    "A more useful digital presence and secure online experience for a leading security group.",
  "ehcc-clock-in-app":
    "A connected attendance platform for members, departmental teams and church leadership.",
  preppod:
    "A digital music-learning ecosystem designed to support learners, parents and instructors.",
  "septa-lms":
    "An in-house learning environment built around practical training and measurable progress.",
  toviri:
    "A mobile travel companion bringing itinerary planning, transport support and safety together.",
};

const clientGroups: {
  id: string;
  title: string;
  intro: string;
  projects: UseCase[];
}[] = [
  {
    id: "startups",
    title: "Startups",
    intro:
      "We partner with ambitious teams to turn early ideas into useful digital products. From the first product decisions to a confident launch, we help build the foundations for what comes next.",
    projects: useCases.filter((study) => ["preppod", "toviri"].includes(study.slug)),
  },
  {
    id: "enterprise",
    title: "Enterprise",
    intro:
      "We help established organisations make technology work harder for their people and their customers, creating connected digital experiences around real operational needs.",
    projects: useCases.filter((study) =>
      ["halogen-group", "ehcc-clock-in-app"].includes(study.slug),
    ),
  },
];

function ClientLogo({ study, compact = false }: { study: UseCase; compact?: boolean }) {
  const visual = caseStudyVisualFor(study.slug);
  const label = study.client === "Septa" ? "Septa" : study.client;

  if (visual.logo) {
    return (
      <span
        className={
          "inline-flex items-center justify-center rounded-lg bg-white " +
          (compact ? "h-10 min-w-10 px-2.5" : "h-12 min-w-12 px-3")
        }
      >
        <img
          src={visual.logo}
          alt={visual.logoAlt ?? label + " logo"}
          className={compact ? "max-h-6 max-w-24 object-contain" : "max-h-7 max-w-32 object-contain"}
        />
      </span>
    );
  }

  return (
    <span
      className={
        "inline-flex shrink-0 items-center justify-center rounded-lg bg-brand-pearl font-semibold tracking-[0.04em] text-white " +
        (compact ? "h-10 min-w-10 px-2.5 text-[0.67rem]" : "h-12 min-w-12 px-3 text-[0.72rem]")
      }
    >
      {label}
    </span>
  );
}

function CaseStudyCard({
  study,
  index,
  reduceMotion,
}: {
  study: UseCase;
  index: number;
  reduceMotion: boolean;
}) {
  const visual = caseStudyVisualFor(study.slug);
  const [photoFailed, setPhotoFailed] = useState(false);
  const hasPhoto = Boolean(visual.photo && !photoFailed);
  const projectName = study.title.replace(/ Use Case$/, "");

  return (
    <motion.article
      initial={reduceMotion ? false : { opacity: 0, y: 22 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: false, amount: 0.12 }}
      transition={{
        duration: 0.65,
        delay: (index % 2) * 0.08,
        ease: [0.22, 1, 0.36, 1],
      }}
      className="min-w-0"
    >
      <Link
        to={paths.case(study.slug)}
        className="group block h-full rounded-2xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-8 focus-visible:outline-brand-teal"
      >
        <div
          className={
            "relative aspect-[1.415] overflow-hidden rounded-[1.35rem] border border-brand-pearl/[0.07] " +
            (visual.surface === "pearl" ? "bg-brand-pearl" : "bg-white")
          }
        >
          {hasPhoto ? (
            <img
              src={visual.photo}
              alt={visual.photoAlt ?? ""}
              loading="lazy"
              decoding="async"
              onError={() => setPhotoFailed(true)}
              className={
                "absolute inset-0 size-full transition-transform duration-700 group-hover:scale-[1.035] " +
                (visual.fit === "contain" ? "object-contain" : "object-cover")
              }
            />
          ) : (
            <div className="absolute inset-0 flex items-center justify-center overflow-hidden">
              <div
                aria-hidden
                className="absolute -right-12 -top-24 size-[24rem] rounded-full border border-brand-teal/25"
              />
              <div
                aria-hidden
                className="absolute -right-2 -top-14 size-[17rem] rounded-full border border-brand-teal/20"
              />
              <div
                aria-hidden
                className="absolute -bottom-40 -left-20 size-[25rem] rounded-full bg-brand-teal/10 blur-3xl"
              />
              {visual.logo ? (
                <img
                  src={visual.logo}
                  alt={visual.logoAlt ?? study.client + " logo"}
                  className="relative z-10 max-h-24 max-w-[65%] object-contain sm:max-h-32"
                />
              ) : (
                <span className="relative z-10 text-4xl font-semibold tracking-[-0.06em] text-brand-pearl sm:text-6xl">
                  {study.client}
                </span>
              )}
            </div>
          )}

          <div
            aria-hidden
            className="absolute inset-0 bg-gradient-to-t from-brand-pearl/35 via-transparent to-transparent"
          />
          <span className="absolute left-4 top-4 rounded-full border border-white/65 bg-white/90 px-3 py-1.5 text-[0.64rem] font-semibold uppercase tracking-[0.12em] text-brand-pearl shadow-sm backdrop-blur-sm sm:left-5 sm:top-5">
            {study.kind}
          </span>
          <span className="absolute bottom-4 right-4 flex size-10 items-center justify-center rounded-full border border-white/75 bg-brand-pearl/75 text-white backdrop-blur-sm transition-all duration-300 group-hover:-translate-y-1 group-hover:translate-x-1 group-hover:bg-brand-teal group-hover:text-brand-pearl sm:bottom-5 sm:right-5">
            <MoveUpRight className="size-4" />
          </span>
        </div>

        <div className="pt-5 sm:pt-6">
          <div className="flex items-center gap-3">
            <ClientLogo study={study} compact />
            <h3 className="min-w-0 truncate text-[1.32rem] font-semibold tracking-[-0.04em] text-brand-pearl transition-colors duration-300 group-hover:text-mint sm:text-[1.5rem]">
              {projectName}
            </h3>
          </div>

          <p className="mt-4 max-w-xl text-[0.91rem] leading-[1.8] text-muted sm:text-[0.95rem]">
            {summaries[study.slug] ?? study.overview}
          </p>

          <span className="mt-5 inline-flex items-center gap-2 rounded-full border border-brand-pearl/20 px-4 py-2.5 text-[0.78rem] font-semibold text-brand-pearl transition-all duration-300 group-hover:border-brand-teal group-hover:bg-brand-teal group-hover:text-brand-pearl">
            View case study
            <ArrowUpRight className="size-3.5 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
          </span>
        </div>
      </Link>
    </motion.article>
  );
}

function ClientGroup({
  group,
  reduceMotion,
}: {
  group: (typeof clientGroups)[number];
  reduceMotion: boolean;
}) {
  return (
    <section id={group.id} className="scroll-mt-28 py-16 sm:py-20 lg:py-24">
      <div className="wrap">
        <ScrollReveal style="up" className="mx-auto mb-11 max-w-3xl text-center sm:mb-14 lg:mb-16">
          <p className="mb-4 text-[0.68rem] font-semibold uppercase tracking-[0.2em] text-mint">
            Who we build with
          </p>
          <h2 className="text-[clamp(2.5rem,5vw,4.3rem)] font-semibold leading-[0.98] tracking-[-0.065em] text-brand-pearl">
            {group.title}
          </h2>
          <p className="mx-auto mt-5 max-w-2xl text-[0.96rem] leading-[1.85] text-muted sm:text-[1.02rem]">
            {group.intro}
          </p>
        </ScrollReveal>

        <div className="grid items-start gap-x-9 gap-y-14 md:grid-cols-2 lg:gap-x-14 lg:gap-y-16">
          {group.projects.map((study, index) => (
            <CaseStudyCard
              key={study.slug}
              study={study}
              index={index}
              reduceMotion={reduceMotion}
            />
          ))}
        </div>
      </div>
    </section>
  );
}

function InHouseFeature({ reduceMotion }: { reduceMotion: boolean }) {
  const study = useCases.find((item) => item.slug === "septa-lms");
  if (!study) return null;

  const visual = caseStudyVisualFor(study.slug);

  return (
    <section className="bg-[#f1f5f3] py-16 sm:py-20 lg:py-24">
      <div className="wrap">
        <motion.div
          initial={reduceMotion ? false : { opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: false, amount: 0.15 }}
          transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
          className="grid overflow-hidden rounded-[1.5rem] bg-brand-pearl text-white lg:grid-cols-[1fr_1fr]"
        >
          <div className="flex flex-col justify-center p-7 sm:p-10 lg:p-14">
            <p className="mb-5 text-[0.68rem] font-semibold uppercase tracking-[0.2em] text-brand-teal">
              Built by Septa · In-house product
            </p>
            <h2 className="max-w-xl text-[clamp(2.2rem,4.2vw,3.7rem)] font-semibold leading-[1.02] tracking-[-0.06em]">
              We build the tools we believe in.
            </h2>
            <p className="mt-5 max-w-lg text-[0.94rem] leading-[1.85] text-white/68">
              Septa LMS is our own learning environment, created to support practical
              technology education, project-based learning and learner progress.
            </p>
            <Link
              to={paths.case(study.slug)}
              className="group mt-8 inline-flex w-fit items-center gap-2 rounded-full border border-white/35 px-5 py-3 text-[0.82rem] font-semibold text-white transition-colors hover:border-brand-teal hover:bg-brand-teal hover:text-brand-pearl"
            >
              Explore Septa LMS
              <ArrowUpRight className="size-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </Link>
          </div>
          <div className="relative min-h-[18rem] overflow-hidden bg-white sm:min-h-[24rem] lg:min-h-[30rem]">
            {visual.photo ? (
              <img
                src={visual.photo}
                alt={visual.photoAlt ?? "Septa LMS"}
                loading="lazy"
                className="absolute inset-0 size-full object-contain"
              />
            ) : (
              <div className="absolute inset-0 flex items-center justify-center">
                <ClientLogo study={study} />
              </div>
            )}
            <div aria-hidden className="absolute inset-0 bg-gradient-to-r from-brand-pearl/35 via-transparent to-transparent" />
          </div>
        </motion.div>
      </div>
    </section>
  );
}

export default function Cases() {
  usePageMeta({
    title: "Case Studies | Septa Software",
    description:
      "Explore digital products and platforms Septa Software has designed and developed with startups and established organisations.",
  });

  const reduceMotion = useReducedMotion() ?? false;
  const [headlinePhraseIndex, setHeadlinePhraseIndex] = useState(0);

  useEffect(() => {
    if (reduceMotion) return;
    const interval = window.setInterval(() => {
      setHeadlinePhraseIndex((current) => (current + 1) % headlinePhrases.length);
    }, 2800);
    return () => window.clearInterval(interval);
  }, [reduceMotion]);

  return (
    <div className="overflow-hidden bg-white">
      <section className="relative isolate overflow-hidden bg-white">
        <AnimatedCaseBackdrop variant="light" />
        <div className="wrap relative z-10 pb-20 pt-20 text-center sm:pb-24 sm:pt-24 lg:pb-32 lg:pt-28">
          <nav
            aria-label="Breadcrumb"
            className="mb-12 flex items-center justify-center gap-2 text-[0.76rem] text-muted sm:mb-16"
          >
            <Link to={paths.home()} className="transition-colors hover:text-mint">
              Home
            </Link>
            <span aria-hidden>/</span>
            <span className="text-brand-pearl">Case Studies</span>
          </nav>

          <motion.p
            initial={reduceMotion ? false : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.65, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
            className="mb-6 text-[0.7rem] font-semibold uppercase tracking-[0.2em] text-mint"
          >
            Our work · Septa Software
          </motion.p>
          <motion.h1
            initial={reduceMotion ? false : { opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
            className="mx-auto max-w-5xl text-[clamp(3rem,7.4vw,6.8rem)] font-semibold leading-[0.94] tracking-[-0.075em] text-brand-pearl"
          >
            Digital solutions built around{" "}
            <motion.span
              key={headlinePhrases[headlinePhraseIndex]}
              aria-live="polite"
              aria-atomic="true"
              initial={reduceMotion ? false : { opacity: 0, filter: "blur(12px)", scale: 0.985 }}
              animate={{ opacity: 1, filter: "blur(0px)", scale: 1 }}
              transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
              className="inline-block w-[5.8em] whitespace-nowrap text-left text-mint"
            >
              {headlinePhrases[headlinePhraseIndex]}.
            </motion.span>
          </motion.h1>
          <motion.p
            initial={reduceMotion ? false : { opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.75, delay: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className="mx-auto mt-7 max-w-2xl text-[1rem] leading-[1.9] text-muted sm:text-[1.08rem]"
          >
            From growing startups to established organisations, we turn ideas and business
            challenges into thoughtful digital products built for the people who use them.
          </motion.p>
          <motion.div
            initial={reduceMotion ? false : { opacity: 0, y: 18, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.7, delay: 0.38, ease: [0.22, 1, 0.36, 1] }}
          >
            <Link
              to={paths.contact()}
              className="group mt-8 inline-flex items-center gap-3 rounded-full bg-brand-pearl px-6 py-4 text-[0.86rem] font-semibold text-white transition-all duration-300 hover:-translate-y-1 hover:bg-brand-teal hover:text-brand-pearl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-teal"
            >
              Build with Septa
              <ArrowUpRight className="size-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </Link>
          </motion.div>
        </div>
      </section>

      <div className="bg-[#f5f8f6]">
        <ClientGroup group={clientGroups[0]} reduceMotion={reduceMotion} />
      </div>
      <div className="bg-white">
        <ClientGroup group={clientGroups[1]} reduceMotion={reduceMotion} />
      </div>

      <InHouseFeature reduceMotion={reduceMotion} />

      <section className="bg-white pb-16 sm:pb-20 lg:pb-24">
        <div className="wrap">
          <ScrollReveal style="scale" className="relative isolate overflow-hidden rounded-[1.5rem] bg-brand-pearl px-7 py-12 text-white sm:px-10 sm:py-16 lg:px-16 lg:py-20">
            <div
              aria-hidden
              className="pointer-events-none absolute -right-24 -top-40 size-[32rem] rounded-full border border-brand-teal/20"
            />
            <div
              aria-hidden
              className="pointer-events-none absolute -right-8 -top-24 size-[22rem] rounded-full border border-brand-teal/15"
            />
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 opacity-[0.14]"
              style={{
                backgroundImage: "radial-gradient(rgba(109,177,174,.8) 1px,transparent 1px)",
                backgroundSize: "18px 18px",
                maskImage: "linear-gradient(to left,black,transparent 75%)",
              }}
            />
            <div className="relative mx-auto max-w-3xl text-center">
              <p className="mb-5 inline-flex items-center gap-2 text-[0.68rem] font-semibold uppercase tracking-[0.2em] text-brand-teal">
                <Globe2 className="size-4" />
                We are global
              </p>
              <h2 className="text-[clamp(2.3rem,5.2vw,4.5rem)] font-semibold leading-[0.98] tracking-[-0.065em] text-white">
                Let’s build the future together.
              </h2>
              <p className="mx-auto mt-5 max-w-2xl text-[0.94rem] leading-[1.85] text-white/65 sm:text-[1rem]">
                Great products move beyond borders. We bring product thinking, engineering
                and collaboration together to create digital experiences for organisations
                serving people in different markets and communities.
              </p>
              <Link
                to={paths.contact()}
                className="group mt-8 inline-flex items-center gap-2 rounded-full border border-white/40 px-5 py-3 text-[0.82rem] font-semibold text-white transition-colors hover:border-brand-teal hover:bg-brand-teal hover:text-brand-pearl"
              >
                Build with Septa
                <ArrowUpRight className="size-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </Link>
            </div>
          </ScrollReveal>
        </div>
      </section>

    </div>
  );
}
