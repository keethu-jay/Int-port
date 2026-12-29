import { motion } from 'framer-motion'
import { TOOLS } from '../data/tools'

const fadeIn = { hidden: { opacity: 0, y: 20 }, visible: { opacity: 1, y: 0 } }
const stagger = { visible: { transition: { staggerChildren: 0.08 } } }

export default function PublishedPage() {
  return (
    <div className="relative mx-auto max-w-6xl px-6 pt-24 pb-20">
      <div className="flex items-center gap-4 mb-12">
        <div className="h-1 flex-1 max-w-28 rounded-full bg-gradient-to-r from-transparent to-primary-pink" />
        <motion.h1
          className="font-display text-3xl md:text-4xl font-bold text-primary-blue"
          initial="hidden"
          animate="visible"
          variants={fadeIn}
          transition={{ duration: 0.5 }}
        >
          Published Projects
        </motion.h1>
        <div className="h-1 flex-1 max-w-28 rounded-full bg-gradient-to-l from-transparent to-primary-blue" />
      </div>

      <motion.div
        className="grid gap-8 sm:grid-cols-2 lg:grid-cols-3"
        variants={stagger}
        initial="hidden"
        animate="visible"
      >
        {TOOLS.map((tool) => (
          <motion.article
            key={tool.id}
            className="flex flex-col rounded-2xl border-2 border-primary-blue/70 bg-primary-blue/15 p-5 shadow-xl card-lift"
            variants={fadeIn}
            transition={{ duration: 0.4 }}
          >
            <h2 className="font-display text-xl font-semibold text-primary-blue">{tool.title}</h2>
            <p className="mt-2 text-sm text-page-on-green/90 leading-relaxed">{tool.description}</p>
            <ul className="mt-4 list-disc space-y-1 pl-5 text-sm text-page-on-green/90">
              {tool.features.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
            <div className="mt-4 flex flex-wrap gap-2">
              {tool.tech.map((t) => (
                <span
                  key={t}
                  className="rounded-full bg-primary-blue/40 px-2.5 py-1 text-xs font-medium text-white border border-primary-blue/50"
                >
                  {t}
                </span>
              ))}
            </div>
            <div className="mt-auto pt-5">
              <a
                href={tool.url}
                className="inline-block rounded-full bg-primary-pink px-4 py-2 text-sm font-semibold text-white shadow-md hover:opacity-90"
              >
                Open tool
              </a>
              {tool.credit && <p className="mt-3 text-xs text-page-muted">{tool.credit}</p>}
            </div>
          </motion.article>
        ))}
      </motion.div>
    </div>
  )
}
