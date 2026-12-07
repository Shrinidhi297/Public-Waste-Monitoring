import React from "react";
import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";

interface InteractiveHoverButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  text?: string;
}

const InteractiveHoverButton = React.forwardRef<
  HTMLButtonElement,
  InteractiveHoverButtonProps
>(({ text = "Button", className, children, ...props }, ref) => {
  const content = children ?? text;
  return (
    <button
      ref={ref}
      className={cn(
        "group relative inline-flex items-center justify-center min-w-[8rem] w-auto cursor-pointer overflow-hidden rounded-full border border-line bg-panel px-6 py-2.5 text-center font-semibold text-xs transition-all duration-300",
        className,
      )}
      {...props}
    >
      <span className="inline-block whitespace-nowrap transition-all duration-300 group-hover:translate-x-4 group-hover:opacity-0">
        {content}
      </span>
      <div className="absolute inset-0 z-10 flex h-full w-full translate-x-6 items-center justify-center gap-1.5 opacity-0 transition-all duration-300 group-hover:translate-x-0 group-hover:opacity-100">
        <span className="whitespace-nowrap">{content}</span>
        <ArrowRight className="w-3.5 h-3.5" />
      </div>
      <div className="absolute left-[15%] top-[50%] h-1.5 w-1.5 -translate-y-1/2 scale-100 rounded-full bg-accent/20 transition-all duration-300 group-hover:left-0 group-hover:top-0 group-hover:translate-y-0 group-hover:h-full group-hover:w-full group-hover:scale-100 group-hover:bg-accent/15"></div>
    </button>
  );
});

InteractiveHoverButton.displayName = "InteractiveHoverButton";

export { InteractiveHoverButton };
