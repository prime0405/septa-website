import { Link } from "react-router-dom";
import { ArrowLeft, ArrowRight, ArrowUpRight, ChevronRight } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import type { UseCase } from "../../data/useCases";
import { useCases } from "../../data/useCases";
import { paths } from "../../lib/paths";
import { caseStudyVisualFor, type CaseStudyVisual } from "../../lib/photos";
import AnimatedCaseBackdrop from "../../components/ui/AnimatedCaseBackdrop";
import ScrollReveal from "../../components/ui/ScrollReveal";

const CASE_STORY: Record<string, { headline: string; introduction: string; coverNote: string }> = {
  "halogen-group": {
    headline: "A clearer digital front door for security.",
    introduction: "A connected website and secure client experience for one of the region’s leading security groups.",
    coverNote: "Website and secure client extranet",
  },
  "ehcc-clock-in-app": {
    headline: "A more connected way to manage attendance.",
    introduction: "A web and mobile attendance experience for members and church leadership.",
    coverNote: "Attendance platform for members and leadership",
  },
  preppod: {
    headline: "Making music learning more engaging.",
    introduction: "A learning platform and public website for music students, parents, instructors and administrators.",
    coverNote: "Website and adaptive learning platform",
  },
  "septa-lms": {
    headline: "A more practical path into technology.",
    introduction: "An in-house learning environment built around hands-on technology education and learner progress.",
    coverNote: "In-house technology learning platform",
  },
  toviri: {
    headline: "A smarter companion for every journey.",
    introduction: "A mobile travel assistant bringing itinerary planning, transport support and safety tools together.",
    coverNote: "Mobile travel assistant",
  },
};

function CaseCoverVisual({ study, visual }: { study: UseCase; visual: CaseStudyVisual }) {
  const reduceMotion = useReducedMotion() ?? false;

  return (
    <div className="relative aspect-[1600/1131] w-full overflow-hidden rounded-[1.65rem] border border-white/10 bg-white shadow-[0_34px_100px_-48px_rgba(0,0,0,.75)]">
      {visual.photo ? (
        <motion.img
          src={visual.photo}
          alt={visual.photoAlt ?? study.client + " use case cover"}
          fetchPriority="high"
          decoding="async"
          initial={false}
          animate={reduceMotion ? undefined : { scale: [1, 1.012, 1] }}
          transition={{ duration: 34, ease: "easeInOut", repeat: Infinity }}
          className="absolute inset-0 size-full object-contain"
        />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center bg-brand-pearl text-white">
          <span className="text-4xl font-semibold tracking-[-0.06em]">{study.client}</span>
        </div>
      )}
      {/* No slide number, corner watermark, or extra Septa logo is layered over the supplied artwork. */}
    </div>
  );
}

export default function EnyataCaseStudy({ study }: { study: UseCase }) {
  const reduceMotion = useReducedMotion() ?? false;
  const visual = caseStudyVisualFor(study.slug);
  const story = CASE_STORY[study.slug] ?? {
    headline: study.client,
    introduction: study.overview,
    coverNote: study.kind,
  };
  const currentIndex = useCases.findIndex((item) => item.slug === study.slug);
  const nextStudy = useCases[(currentIndex + 1) % useCases.length];

  return (
    <main className="overflow-hidden bg-white">
      <section className="relative isolate overflow-hidden bg-brand-pearl text-white">
        <AnimatedCaseBackdrop variant="dark" />
        <div className="wrap relative z-10 py-9 sm:py-12 lg:py-14">
          <ScrollReveal style="soft" className="mb-10 sm:mb-14">
            <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-[0.76rem] text-white/50">
              <Link to={paths.home()} className="transition-colors hover:text-brand-teal">Home</Link>
              <ChevronRight aria-hidden className="size-3" />
              <Link to={paths.cases()} className="transition-colors hover:text-brand-teal">Case Studies</Link>
              <ChevronRight aria-hidden className="size-3" />
              <span className="text-white/85">{study.client}</span>
            </nav>
          </ScrollReveal>

          <div className="grid items-center gap-9 lg:grid-cols-[0.88fr_1.12fr] lg:gap-14">
            <div className="max-w-2xl">
              <motion.div
                className="mb-7 flex min-h-10 items-center"
                initial={reduceMotion ? false : { opacity: 0, x: -18 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.65, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
              >
                {visual.logo ? (
                  <img
                    src={visual.logo}
                    alt={visual.logoAlt ?? study.client + " logo"}
                    className="max-h-10 max-w-44 object-contain object-left"
                  />
                ) : (
                  <span className="text-sm font-semibold tracking-[0.08em] text-brand-teal">{study.client}</span>
                )}
              </motion.div>

              <motion.p
                initial={reduceMotion ? false : { opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.65, delay: 0.16, ease: [0.22, 1, 0.36, 1] }}
                className="mb-4 text-[0.7rem] font-semibold uppercase tracking-[0.2em] text-brand-teal"
              >
                {study.kind}
              </motion.p>

              <motion.h1
                initial={reduceMotion ? false : { opacity: 0, y: 26 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.85, delay: 0.22, ease: [0.22, 1, 0.36, 1] }}
                className="max-w-xl text-[clamp(2.5rem,5.2vw,4.85rem)] font-semibold leading-[0.98] tracking-[-0.065em] text-white"
              >
                {story.headline}
              </motion.h1>

              <motion.p
                initial={reduceMotion ? false : { opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.72, delay: 0.34, ease: [0.22, 1, 0.36, 1] }}
                className="mt-6 max-w-lg text-[0.98rem] leading-[1.8] text-white/65 sm:text-[1.04rem]"
              >
                {story.introduction}
              </motion.p>

              <motion.div
                initial={reduceMotion ? false : { opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.72, delay: 0.45, ease: [0.22, 1, 0.36, 1] }}
                className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-3 text-[0.78rem] text-white/65"
              >
                <span>{story.coverNote}</span>
                <span aria-hidden className="hidden size-1 rounded-full bg-brand-teal sm:block" />
                <a href="#project-visuals" className="inline-flex items-center gap-2 font-semibold text-brand-teal transition-colors hover:text-white">
                  Explore the project <ArrowRight className="size-4" />
                </a>
              </motion.div>
            </div>

            <motion.div
              initial={reduceMotion ? false : { opacity: 0, y: 24, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.9, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
            >
              <CaseCoverVisual study={study} visual={visual} />
            </motion.div>
          </div>
        </div>
      </section>

      <div id="project-visuals">
        {visual.slides.map((slide, index) => (
          <section
            key={slide.src}
            className={index % 2 === 0 ? "bg-[#f3f7f6] py-14 sm:py-16 lg:py-24" : "bg-white py-14 sm:py-16 lg:py-24"}
          >
            <div className="wrap">
              <ScrollReveal style="up" className="mx-auto mb-7 max-w-3xl text-center sm:mb-10">
                <p className="mb-3 text-[0.67rem] font-semibold uppercase tracking-[0.2em] text-mint">{slide.eyebrow}</p>
                <h2 className="text-[clamp(1.8rem,3.8vw,3.2rem)] font-semibold leading-[1.02] tracking-[-0.055em] text-brand-pearl">{slide.heading}</h2>
                <p className="mx-auto mt-3 max-w-2xl text-[0.88rem] leading-[1.7] text-muted">{slide.caption}</p>
              </ScrollReveal>
              <ScrollReveal style="scale" className="mx-auto max-w-7xl overflow-hidden rounded-xl border border-brand-pearl/[0.06] bg-white shadow-[0_22px_70px_-50px_rgba(6,24,32,.32)]">
                <img
                  src={slide.src}
                  alt={slide.alt}
                  loading="lazy"
                  decoding="async"
                  className="block h-auto w-full"
                />
                {/* Original slide is displayed cleanly, without decorative numbering or a Septa corner mark. */}
              </ScrollReveal>
            </div>
          </section>
        ))}
      </div>

      <section className="bg-[#061820] py-14 text-white sm:py-16 lg:py-20">
        <div className="wrap">
          <ScrollReveal
            style="scale"
            className="mx-auto max-w-4xl rounded-2xl border border-brand-teal/30 bg-gradient-to-br from-[#10323d] to-[#09232d] px-7 py-10 text-center shadow-[0_24px_80px_-42px_rgba(0,0,0,.7)] sm:px-12 sm:py-14"
          >
            <p className="mb-4 text-[0.69rem] font-bold uppercase tracking-[0.2em] text-[#91E0D8]">
              Have a project in mind?
            </p>
            <h2 className="text-[clamp(2rem,4.3vw,3.7rem)] font-bold leading-[1.02] tracking-[-0.06em] text-[#FFFFFF] drop-shadow-[0_2px_16px_rgba(0,0,0,0.2)]">
              Let’s build something that works.
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-[0.95rem] leading-[1.8] text-[#DCE9E8]">
              Tell us what you’re looking to create. We’ll help you find the right way forward.
            </p>
            <Link
              to={paths.contact()}
              className="group mt-7 inline-flex items-center gap-2 rounded-full bg-[#8BD6CE] px-6 py-3.5 text-[0.84rem] font-bold text-[#061820] shadow-sm transition-all hover:-translate-y-0.5 hover:bg-[#B0EEE7]"
            >
              Build with Septa <ArrowUpRight className="size-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </Link>
          </ScrollReveal>
          <div className="mt-8 flex flex-col gap-5 border-t border-white/10 pt-6 sm:flex-row sm:items-center sm:justify-between">
            <Link to={paths.cases()} className="inline-flex items-center gap-2 text-[0.83rem] font-semibold text-white/75 transition-colors hover:text-brand-teal"><ArrowLeft className="size-4" /> Back to all case studies</Link>
            {nextStudy && nextStudy.slug !== study.slug ? <Link to={paths.case(nextStudy.slug)} className="group inline-flex items-center gap-3 text-[0.83rem] font-semibold text-white/75 transition-colors hover:text-brand-teal">Explore {nextStudy.client}<ArrowRight className="size-4 transition-transform group-hover:translate-x-1" /></Link> : null}
          </div>
        </div>
      </section>
    </main>
  );
}
