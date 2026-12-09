import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";
import { AnimatedThemeToggler } from "./animated-theme-toggler";
import styles from "./account.module.css";

export function CredentialsFrame({ children }: { children: ReactNode }) {
  return (
    <div className={styles.signup}>
      <header className={styles.signupHeader}>
        <Link className="brand" href="/" aria-label="Myco home">
          <img src="/marketing/myco-mark.png" alt="" />Myco
        </Link>
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <AnimatedThemeToggler />
          <Link className={styles.back} href="/">
            <ArrowLeft size={15} aria-hidden="true" /> Back to Myco
          </Link>
        </div>
      </header>
      <div className={styles.signupBackground}>
        <main className={styles.signupLayout}>
          <section className={`${styles.card} ${styles.signupCard}`} aria-labelledby="account-heading">
            {children}
          </section>
        </main>
      </div>
    </div>
  );
}
