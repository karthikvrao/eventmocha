import * as React from "react"
import { cn } from "@/lib/utils"

export function Avatar({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("relative flex h-8 w-8 shrink-0 overflow-hidden rounded-full", className)} {...props}>
      {children}
    </div>
  )
}

export function AvatarImage({ src, alt, className }: { src?: string; alt?: string; className?: string }) {
  if (!src) return null
  return <img src={src} alt={alt || "Avatar"} className={cn("aspect-square h-full w-full object-cover", className)} />
}

export function AvatarFallback({ className, children }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("flex h-full w-full items-center justify-center rounded-full bg-amber-500/20 text-amber-400 font-bold text-xs", className)}>
      {children}
    </div>
  )
}
