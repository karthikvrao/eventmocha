import { Sparkles, Calendar, Mic, ArrowRight } from 'lucide-react'

export function App() {
  return (
    <div className="flex flex-col min-h-screen bg-neutral-950 text-neutral-100">
      {/* Top Header */}
      <header className="border-b border-neutral-800/80 px-6 py-4 flex items-center justify-between backdrop-blur-md sticky top-0 z-50">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-xl bg-gradient-to-tr from-amber-500 to-orange-500 flex items-center justify-center shadow-lg shadow-orange-500/20">
            <span className="text-xl">☕</span>
          </div>
          <div>
            <h1 className="font-bold text-lg leading-tight tracking-tight">EventMocha</h1>
            <p className="text-[11px] text-neutral-400">Collaborative Event Co-Pilot</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className="px-2.5 py-1 text-xs font-medium bg-amber-500/10 text-amber-400 border border-amber-500/20 rounded-full flex items-center gap-1.5">
            <Sparkles className="h-3 w-3" />
            Live Agent Mode
          </span>
        </div>
      </header>

      {/* Hero Welcome */}
      <main className="flex-1 flex flex-col items-center justify-center max-w-4xl mx-auto px-6 py-16 text-center">
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-neutral-900 border border-neutral-800 text-xs text-neutral-300 mb-8 shadow-inner">
          <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
          Powered by Gemini 2.5 / 3.x & Google ADK
        </div>

        <h2 className="text-4xl sm:text-6xl font-extrabold tracking-tight text-transparent bg-clip-text bg-gradient-to-b from-white via-neutral-200 to-neutral-500 mb-6">
          Collaborative Event Planning, Reimagined.
        </h2>

        <p className="text-lg text-neutral-400 max-w-2xl mb-10 leading-relaxed">
          Brainstorm themes, design posters, generate Veo teaser videos, and coordinate Google Workspace actions through seamless voice and chat collaboration.
        </p>

        <div className="flex flex-wrap gap-4 justify-center">
          <button className="px-6 py-3.5 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-neutral-950 font-semibold rounded-xl flex items-center gap-2 shadow-lg shadow-orange-500/20 transition-all cursor-pointer">
            <Calendar className="h-4 w-4" />
            Plan an Event
            <ArrowRight className="h-4 w-4" />
          </button>
          <button className="px-6 py-3.5 bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-neutral-200 font-semibold rounded-xl flex items-center gap-2 transition-all cursor-pointer">
            <Mic className="h-4 w-4 text-amber-400" />
            Start Voice Chat
          </button>
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t border-neutral-900 py-6 text-center text-xs text-neutral-500">
        EventMocha &copy; 2026
      </footer>
    </div>
  )
}
export default App
