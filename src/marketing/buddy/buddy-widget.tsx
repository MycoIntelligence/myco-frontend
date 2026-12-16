"use client";

import { lazy, Suspense, useEffect, useRef } from "react";
import dynamic from "next/dynamic";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { X } from "lucide-react";
import { BuddyMascot } from "./buddy-mascot";
import { useBuddyState } from "./buddy-state";
import "./buddy.css";

const LazyBuddyChat = lazy(() => import("./buddy-chat"));
const DynamicBuddy3D = dynamic(() => import("./buddy-mascot-3d"), {
  ssr: false,
  loading: () => <BuddyMascot state="idle" size="lg" />,
});

export function BuddyWidget() {
  const {
    open,
    minimized,
    messages,
    input,
    isLoading,
    errorMessage,
    mascotState,
    showGreetingBubble,
    hydrated,
    openWidget,
    minimizeWidget,
    closeWidget,
    dismissGreeting,
    handleInputChange,
    askQuestion,
    clearConversation,
  } = useBuddyState();

  const reduceMotion = useReducedMotion();
  const launcherRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (wasOpenRef.current && !open) {
      launcherRef.current?.focus();
    }
    wasOpenRef.current = open;
  }, [open]);

  return (
    <div
      className="buddy-root"
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.preventDefault();
          minimizeWidget();
        }
      }}
    >
      <AnimatePresence>
        {open && (
          <Suspense
            fallback={
              <div className="buddy-panel buddy-panel--loading" role="status">
                Loading Myco Buddy...
              </div>
            }
          >
            <LazyBuddyChat
              mascotState={mascotState}
              messages={messages}
              input={input}
              isLoading={isLoading}
              errorMessage={errorMessage}
              onMinimize={minimizeWidget}
              onClose={closeWidget}
              onClear={clearConversation}
              onInputChange={handleInputChange}
              onSubmit={(question) => {
                void askQuestion(question);
              }}
            />
          </Suspense>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {!open && showGreetingBubble && (
          <motion.div
            className="buddy-greeting-toast"
            role="status"
            initial={reduceMotion ? { opacity: 1 } : { opacity: 0, y: 8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.96 }}
            transition={{ duration: reduceMotion ? 0.08 : 0.2 }}
          >
            <button
              type="button"
              className="buddy-greeting-trigger"
              onClick={openWidget}
            >
              Hi, I am Myco Buddy. Have a question about Myco?
            </button>
            <button
              type="button"
              className="buddy-greeting-dismiss"
              aria-label="Dismiss Myco Buddy greeting"
              onClick={dismissGreeting}
            >
              <X size={13} aria-hidden="true" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {!open && (
        <motion.button
          ref={launcherRef}
          type="button"
          className="buddy-launcher"
          aria-label={minimized ? "Resume Myco Buddy chat" : "Open Myco Buddy assistant"}
          aria-expanded={open}
          onClick={openWidget}
          initial={reduceMotion || !hydrated ? false : { opacity: 0, y: 12, scale: 0.92 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          whileHover={reduceMotion ? undefined : { y: -2, scale: 1.03 }}
          whileTap={reduceMotion ? undefined : { scale: 0.97 }}
          transition={{ duration: 0.24, ease: "easeOut" }}
        >
          <DynamicBuddy3D state={mascotState} size={92} interactive />
          {minimized && messages.length > 0 && (
            <span className="buddy-badge" aria-hidden="true">
              {messages.length}
            </span>
          )}
        </motion.button>
      )}
    </div>
  );
}
