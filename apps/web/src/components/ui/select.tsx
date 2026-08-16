import * as React from "react"
import { cn } from "@/lib/utils"
import { ChevronDown } from "lucide-react"

interface SelectContextType {
  value: string
  onValueChange: (val: string) => void
  open: boolean
  setOpen: React.Dispatch<React.SetStateAction<boolean>>
}

const SelectContext = React.createContext<SelectContextType | null>(null)

export interface SelectProps {
  value: string
  onValueChange: (val: string) => void
  children: React.ReactNode
  required?: boolean
}

export function Select({ value, onValueChange, children }: SelectProps) {
  const [open, setOpen] = React.useState(false)
  const selectRef = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (selectRef.current && !selectRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener("mousedown", handleClickOutside)
    return () => document.removeEventListener("mousedown", handleClickOutside)
  }, [])

  return (
    <SelectContext.Provider value={{ value, onValueChange, open, setOpen }}>
      <div ref={selectRef} className="relative w-full">
        {children}
      </div>
    </SelectContext.Provider>
  )
}

export function SelectTrigger({ 
  children, 
  className, 
  id 
}: { 
  children: React.ReactNode
  className?: string
  id?: string 
}) {
  const context = React.useContext(SelectContext)
  if (!context) return null

  return (
    <button
      type="button"
      id={id}
      onClick={() => context.setOpen(prev => !prev)}
      className={cn(
        "flex h-11 w-full items-center justify-between rounded-xl border border-neutral-800 bg-neutral-900/60 px-4 py-2 text-sm text-neutral-100 placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-amber-500/50 focus:border-amber-500/50 transition-all cursor-pointer",
        className
      )}
    >
      {children}
      <ChevronDown className="h-4 w-4 text-neutral-400 opacity-60 shrink-0 ml-2" />
    </button>
  )
}

export function SelectValue({ placeholder }: { placeholder?: string }) {
  const context = React.useContext(SelectContext)
  if (!context) return null
  return <span className={context.value ? "text-neutral-100" : "text-neutral-500"}>{context.value || placeholder}</span>
}

export function SelectContent({ 
  children, 
  className 
}: { 
  children: React.ReactNode
  className?: string 
}) {
  const context = React.useContext(SelectContext)
  if (!context || !context.open) return null

  return (
    <div
      className={cn(
        "absolute left-0 top-full z-50 mt-1 max-h-60 w-full overflow-auto rounded-xl border border-neutral-800 bg-neutral-900 p-1.5 shadow-2xl backdrop-blur-xl animate-in fade-in zoom-in-95",
        className
      )}
    >
      {children}
    </div>
  )
}

export function SelectItem({ 
  value, 
  children, 
  className 
}: { 
  value: string
  children: React.ReactNode
  className?: string 
}) {
  const context = React.useContext(SelectContext)
  if (!context) return null

  const isSelected = context.value === value

  return (
    <div
      onClick={() => {
        context.onValueChange(value)
        context.setOpen(false)
      }}
      className={cn(
        "relative flex w-full cursor-pointer select-none items-center rounded-lg px-3 py-2 text-sm outline-none transition-colors",
        isSelected 
          ? "bg-amber-500/20 text-amber-300 font-semibold" 
          : "text-neutral-300 hover:bg-neutral-800 hover:text-neutral-100",
        className
      )}
    >
      {children}
    </div>
  )
}
