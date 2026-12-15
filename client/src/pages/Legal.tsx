// Terms of Service, Privacy Policy, Copyright policy and Accessibility statement (English only). The operator's name and contact email come
// from the server's .env (LEGAL_NAME, CONTACT_EMAIL), so they never sit in the public repository.
import { Link } from "react-router-dom";
import { TopBar } from "./Home";
import { useSiteConfig } from "../lib";
import { REPORT_RETENTION_DAYS } from "../../../shared/types";

const UPDATED = "December 14, 2026";

function useLegal() {
  const config = useSiteConfig();
  const name = config?.legal.name || "the operator of AudQuiz";
  const email = config?.legal.email;
  const mail = email ? <a href={`mailto:${email}`}>{email}</a> : <em>(contact address not set yet)</em>;
  return { name, mail, loaded: !!config };
}

function LegalPage({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="page legal">
      <TopBar />
      <article className="legal-body ltr-page" lang="en" dir="ltr">
        <h1>{title}</h1>
        <p className="muted">Last updated: {UPDATED}</p>
        {children}
        <nav className="legal-links muted" aria-label="Legal pages">
          <Link to="/terms">Terms of Service</Link>
          <Link to="/privacy">Privacy Policy</Link>
          <Link to="/copyright">Copyright</Link>
          <Link to="/accessibility">Accessibility</Link>
        </nav>
      </article>
    </div>
  );
}

export function Terms() {
  const { name, mail } = useLegal();
  return (
    <LegalPage title="Terms of Service">
      <p>
        AudQuiz is a website for making quizzes and playing them live: a host shows the quiz on a big screen and
        players answer from their phones. AudQuiz is run by {name} ("we", "us"). By using AudQuiz, or by signing in,
        you agree to these terms. If you don't agree, please don't use it.
      </p>

      <h2>Who can use it</h2>
      <p>
        Anyone can join a game as a player; players don't need an account. To sign in and keep quizzes on AudQuiz you
        must be at least 13 years old, and old enough where you live to agree to these terms (or have a parent or
        guardian agree for you). If you run a game for children, such as a class, you are responsible for using
        AudQuiz in a way that suits them and follows your school's or organisation's rules.
      </p>

      <h2>Your account</h2>
      <p>
        You sign in with your GitHub account. Keep it secure: what's done with your AudQuiz account is your
        responsibility. Free accounts have limits (for example on the number of quizzes, the space for files and the
        games running at once). We may change these limits; we'll try not to take away anything you're already using.
      </p>

      <h2>Your quizzes and files</h2>
      <p>
        What you create stays yours. So that AudQuiz can work, you allow us to store, copy, display and send your
        quizzes and files to the people you play or share them with, and, if you make a quiz public and we approve it,
        to anyone using AudQuiz. This permission ends when you delete the quiz, except for copies in backups, which are
        replaced over time.
      </p>
      <p>
        You must have the right to use everything you upload. That includes music, videos, pictures, fonts and 3D models.
        Before your first music, video or 3D model upload we ask you to confirm this. Playing a song at a private event may be
        fine where you are, while sharing it publicly may need permission from whoever owns it. If you aren't sure,
        use material you made yourself or that is licensed for this use. See our <Link to="/copyright">Copyright policy</Link>.
      </p>

      <h2>Public quizzes</h2>
      <p>
        A quiz you mark as public is listed for everyone only after we review and approve it. Changing an approved quiz
        sends it back for review. We may decline a quiz or remove it from the public list at any time, with or without
        giving a reason.
      </p>

      <h2>Things you must not do</h2>
      <ul>
        <li>Upload or show anything illegal, or anything you don't have the right to use.</li>
        <li>Harass or threaten people, or post hateful, sexually explicit or violent content, including in player and team names.</li>
        <li>Pretend to be someone else, or collect other people's personal information through a quiz.</li>
        <li>Try to break, overload or get around the limits or security of AudQuiz, or access what isn't yours.</li>
        <li>Use automated tools to create accounts, quizzes or players in bulk.</li>
      </ul>
      <p>
        We may remove content, end games, or suspend or close accounts that break these terms, and we may tell the
        owner why. Repeat copyright infringers will lose their accounts.
      </p>

      <h2>The service is provided "as is"</h2>
      <p>
        AudQuiz is free and still being built. We do our best to keep it running and to keep your quizzes safe, but we
        can't promise it will always be available, free of mistakes, or that nothing will ever be lost. A game in
        progress may end if the server restarts. Keep your own copy of anything important. To the extent the law
        allows, AudQuiz is provided without warranties of any kind, express or implied, including fitness for a
        particular purpose.
      </p>

      <h2>Limitation of liability</h2>
      <p>
        To the extent the law allows, we are not liable for indirect, incidental or consequential losses, or for lost
        data, profits or opportunities, arising from your use of AudQuiz. Our total liability for any claim about
        AudQuiz is limited to US$50. Some places don't allow these limits, so they may not apply to you.
      </p>

      <h2>Changes and ending</h2>
      <p>
        We may change these terms. If a change matters, we'll show a notice on the site before it takes effect; using
        AudQuiz after that means you accept the new terms. You can stop using AudQuiz at any time, and you can ask us
        to delete your account and quizzes by writing to {mail}. We may change or stop AudQuiz; if we stop it, we'll
        try to give notice so you can keep copies of your quizzes.
      </p>

      <h2>Law</h2>
      <p>
        These terms are governed by the laws of the State of New York, United States, without regard to its rules on
        conflicts of law. Disputes will be handled by the state or federal courts in New York, unless the law where you
        live gives you the right to go to your local courts.
      </p>

      <h2>Contact</h2>
      <p>Questions about these terms: {mail}.</p>
    </LegalPage>
  );
}

export function Privacy() {
  const { name, mail } = useLegal();
  return (
    <LegalPage title="Privacy Policy">
      <p>
        This explains what AudQuiz stores about you, why, and what you can do about it. AudQuiz is run by {name}.
        Write to {mail} with any privacy question or request.
      </p>

      <h2>Players</h2>
      <p>
        Players don't need an account. To join a game you type a name. Your name, answers and score are kept only
        while the game runs: in the server's memory, with a temporary copy on the same server so the game can carry on
        if the server restarts. Both are deleted when the game closes (the copy at the latest a day after the game's
        last change); they are never saved to the database.
        Your phone keeps a small token for that game in its browser so you can reconnect if the page reloads. We
        suggest using a first name or nickname rather than your full name.
      </p>
      <p>
        When a game hosted by a signed-in person reaches its final results, we save an anonymous report of it for the
        host and the quiz's owner: how many players chose each answer, how many got each question right, average answer
        times, and how final scores were spread. It contains no names and nothing that identifies a player, and it is
        deleted after {REPORT_RETENTION_DAYS} days.
      </p>

      <h2>People who sign in</h2>
      <p>You sign in with GitHub. From GitHub we receive and keep:</p>
      <ul>
        <li>your GitHub user number, username, display name and profile picture address, to show who is signed in;</li>
        <li>the dates your account was created and last signed in.</li>
      </ul>
      <p>
        GitHub also tells us your verified email addresses when you sign in. We use them only at that moment, to
        recognise the site owner's account, and we don't store them. We never see your GitHub password and we can't
        act on your GitHub account.
      </p>
      <p>
        We also keep what you create: your quizzes, the files you upload (pictures, music, videos, fonts, 3D models), their
        sharing settings and review status, the anonymous reports of games you hosted (see above), and, if
        applicable, the date you confirmed you may use the music, videos and 3D models you upload.
      </p>

      <h2>Quizzes kept on your device</h2>
      <p>
        If you make a quiz without signing in, it is stored only in your browser, with its files. When you host it, its
        questions are sent to the server for that game only and kept, like the game itself, until the game closes. Its
        files stay on your device.
      </p>

      <h2>Cookies and browser storage</h2>
      <p>
        AudQuiz uses only what it needs to work. There are no advertising or tracking cookies and no analytics.
      </p>
      <ul>
        <li><strong>aq_session</strong>: keeps you signed in, for up to 30 days or until you sign out. We store only a scrambled (hashed) form of it.</li>
        <li><strong>aq_oauth</strong>: protects the sign-in with GitHub; it lasts 10 minutes.</li>
        <li>Browser storage: device-only quizzes, quizzes this browser remembers from before accounts, and your place in a game you host or play.</li>
      </ul>

      <h2>Technical data</h2>
      <p>
        Like most websites, our server sees your IP address. We use it in memory to limit abuse (for example, too many
        requests in a minute), and our web server's logs record it with the pages requested; those logs are deleted
        after a few weeks. We use them only to keep AudQuiz running and secure.
      </p>
      <p>
        When something breaks, an error report may be sent to Sentry, our error-tracking service: what went wrong,
        the page's address (without any secret link keys), and your browser and system type. It doesn't include your
        name, answers, quizzes, cookies or IP address. Sentry keeps them for a limited time, and we use them only to fix
        bugs.
      </p>

      <h2>Who else is involved</h2>
      <ul>
        <li><strong>GitHub</strong>, for signing in. Its own privacy statement applies to your GitHub account.</li>
        <li>Our <strong>hosting provider</strong>, whose servers store AudQuiz's data.</li>
        <li><strong>Sentry</strong> (Functional Software, Inc.), which receives the error reports described above.</li>
      </ul>
      <p>
        We don't sell your information or share it for advertising. We may disclose information if the law requires it,
        or to protect people's safety or the rights of others (for example, a valid copyright notice).
      </p>

      <h2>How long we keep it</h2>
      <p>
        Your account and quizzes are kept until you delete them or ask us to delete your account. Deleted quizzes and
        files are removed right away, except from backups, which are replaced over time. Game reports are deleted
        {" "}{REPORT_RETENTION_DAYS} days after the game (or sooner, if the host or the quiz's owner deletes them); players' names and
        individual answers are never saved.
      </p>

      <h2>Your choices and rights</h2>
      <p>
        You can see and change your quizzes at any time, delete them, and sign out. To get a copy of what we hold about
        you, correct it, or delete your account, write to {mail}; we'll answer within 30 days. Depending on where you
        live (for example the EU, the UK or California), you may have further rights, including complaining to your
        data protection authority.
      </p>

      <h2>Children</h2>
      <p>
        Accounts are for people aged 13 or older. Children may play in games run by a teacher or another adult; they
        only type a name, which isn't saved. If you believe a child under 13 has signed in, write to {mail} and we'll
        delete the account.
      </p>

      <h2>Changes</h2>
      <p>If we change this policy in a way that matters, we'll show a notice on the site first.</p>
    </LegalPage>
  );
}

export function Copyright() {
  const { name, mail } = useLegal();
  return (
    <LegalPage title="Copyright policy">
      <p>
        AudQuiz lets people upload music, videos, pictures, fonts and 3D models to their quizzes. Uploaders must have the right to
        use them (see the <Link to="/terms">Terms of Service</Link>). We respect copyright and respond to notices of
        infringement under the US Digital Millennium Copyright Act (DMCA).
      </p>

      <h2>Reporting infringement</h2>
      <p>
        If you believe something on AudQuiz infringes your copyright, send a notice to our designated agent, {name}, at{" "}
        {mail}, with:
      </p>
      <ol>
        <li>your physical or electronic signature;</li>
        <li>the work you believe is infringed;</li>
        <li>where it is on AudQuiz: the file's address (it starts with <code>/media/</code>), or the quiz's link, so we can find it;</li>
        <li>your name, postal address, phone number and email;</li>
        <li>a statement that you believe in good faith the use isn't authorised by the copyright owner, its agent or the law;</li>
        <li>a statement, under penalty of perjury, that your notice is accurate and that you are the owner or authorised to act for them.</li>
      </ol>
      <p>
        We'll remove or disable the material and tell the quiz's owner why. Knowingly false notices can make you liable
        for damages.
      </p>

      <h2>Counter-notice</h2>
      <p>
        If your file was removed and you believe that was a mistake or that you have the right to use it, you can send
        a counter-notice to {mail} with: your signature; the removed file and where it was; a statement under penalty of
        perjury that you believe in good faith it was removed by mistake or misidentification; your name, address and
        phone number; and a statement that you consent to the jurisdiction of the federal court for your address (or,
        outside the US, any judicial district where we may be found) and will accept service from the person who sent
        the notice. Unless they tell us they've gone to court, we may restore the material 10 to 14 business days later.
      </p>

      <h2>Repeat infringers</h2>
      <p>We close the accounts of people who repeatedly infringe copyright.</p>

      <h2>Hosting a game with music</h2>
      <p>
        Playing music at a live event can need a licence of its own (for example from a performing rights organisation),
        whatever the tool used to play it. That is the host's responsibility.
      </p>
    </LegalPage>
  );
}

export function Accessibility() {
  const { mail } = useLegal();
  return (
    <LegalPage title="Accessibility statement">
      <p>
        We want everyone to be able to play, host and make quizzes on AudQuiz, including people who use a keyboard, a
        screen reader, magnification, or who are sensitive to motion. We aim to meet the Web Content Accessibility
        Guidelines (WCAG) 2.2 at level AA. AudQuiz has not had an independent audit, so this statement describes our own
        checks and what we know still falls short.
      </p>

      <h2>What we have done</h2>
      <ul>
        <li>Everything can be used with a keyboard, with a visible focus outline. Dialogs keep focus inside them, close with Escape and return focus where it was.</li>
        <li>Screen readers hear what happens in a game: new questions, time running out, whether an answer was right, the score and the rank.</li>
        <li>Players can turn on <strong>Show questions on my phone</strong> (the "Aa" button) to read the question and the answers on their own phone instead of the big screen, make the text bigger, and switch to a more readable font (Atkinson Hyperlegible).</li>
        <li>Answers are told apart by letter and shape as well as by color.</li>
        <li>Answer text is automatically a lighter or darker shade of the answer's color, with enough contrast to read easily. All answers use light text or all use dark text, so the answers look even; the quiz editor warns its author when an answer color can't reach enough contrast that way.</li>
        <li>If your device asks for reduced motion, animations, falling pictures and typing effects are turned off.</li>
        <li>AudQuiz is available in English, Hebrew (right to left) and French. Quiz text is shown in the direction it was written in.</li>
        <li>The quiz editor warns when a theme's colors don't contrast enough to read easily.</li>
      </ul>

      <h2>Known limitations</h2>
      <ul>
        <li>
          <strong>Quiz content is written by its authors.</strong> Pictures in quizzes have no text descriptions yet, and
          video and sound clips have no captions or transcripts. Players who can't see or hear them may miss what a
          question is about.
        </li>
        <li>
          <strong>Questions are timed.</strong> The countdown is part of the game, so players can't extend it themselves.
          A host can give everyone more time by choosing longer time limits in the editor.
        </li>
        <li>
          <strong>Theme colors are chosen by the quiz's author.</strong> The editor warns about hard-to-read colors but
          doesn't stop the author from using them.
        </li>
        <li>The big screen is designed to be seen from across a room; people who rely on a screen reader follow the game on their phone.</li>
        <li>The legal pages, this statement and the admin pages are in English only.</li>
      </ul>

      <h2>Tell us about a problem</h2>
      <p>
        If something on AudQuiz is hard or impossible for you to use, please write to {mail}. Tell us which page or
        screen it was, what you were trying to do, and what device, browser and assistive technology you use. We'll try
        to answer within a week.
      </p>
    </LegalPage>
  );
}
