import { CredentialsFrame } from "@/src/marketing/credentials-frame";
import styles from "@/src/marketing/account.module.css";

export default function AccountLoading() {
  return (
    <CredentialsFrame>
      <h1 id="account-heading">Your account</h1>
      <p className={styles.intro}>Loading your profile…</p>
    </CredentialsFrame>
  );
}
