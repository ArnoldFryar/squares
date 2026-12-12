import { Link, useLocation } from 'react-router-dom';
import { useEffect } from 'react';
import { TopBar } from './Home.jsx';
import { Footer, CONTACT_EMAIL, COMPANY } from '../components.jsx';

const UPDATED = 'December 9, 2026';

function Section({ title, children }) {
  return (
    <section className="legal-section">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function Terms() {
  return (
    <>
      <h1>Terms of Service</h1>
      <p className="muted small">Last updated {UPDATED}</p>
      <p>
        These terms cover your use of GotSquares at gotsquares.com (the "Service"), operated by {COMPANY} ("we," "us"). By creating an account,
        creating a board or claiming a square, you agree to them.
      </p>
      <Section title="What GotSquares is">
        <p>
          GotSquares is software for organizing football and basketball squares pools. Commissioners create boards and share them; players claim
          squares; the Service draws numbers, tracks scores and shows results.
        </p>
        <p>
          <b>We do not accept, hold, transfer or pay out any money between commissioners and players.</b> Any entry fees, pots or payouts are
          arranged entirely between the commissioner and players, outside the Service. The only payment we process is the fee a commissioner pays
          us to activate a board.
        </p>
      </Section>
      <Section title="Your responsibilities">
        <ul>
          <li>You must be at least 18 years old to create an account or claim a square.</li>
          <li>
            Commissioners are solely responsible for making sure their pool complies with the laws where they and their players are located,
            including any rules on gambling, charitable gaming or prizes.
          </li>
          <li>Keep your password private. You are responsible for activity on your account.</li>
          <li>Don't use the Service for anything unlawful, abusive or deceptive, or to harass anyone.</li>
          <li>Don't try to break, overload, scrape or get around the security of the Service.</li>
        </ul>
      </Section>
      <Section title="Board fees">
        <p>
          New accounts may receive free boards. After that, activating a board costs the price shown in the app at the time of purchase, charged
          through Stripe. See our <Link to="/refunds">Refund Policy</Link> for refunds.
        </p>
      </Section>
      <Section title="Scores and results">
        <p>
          Live scores come from a third-party data provider and may be delayed or occasionally wrong. Commissioners can correct any score
          manually. The commissioner's final scores are what the board uses. We are not responsible for disputes between commissioners and
          players over results or payouts.
        </p>
      </Section>
      <Section title="Your content">
        <p>
          You keep ownership of what you enter (pool names, player names, notes). You give us permission to store and display it as needed to run
          the Service. We may remove content or suspend accounts that violate these terms.
        </p>
      </Section>
      <Section title="Availability and changes">
        <p>
          We work to keep the Service running, but it is provided "as is" without warranties of any kind, and it may be unavailable at times. We
          may change or discontinue features, and we may update these terms. If we make significant changes, we'll update the date above.
        </p>
      </Section>
      <Section title="Limitation of liability">
        <p>
          To the fullest extent allowed by law, {COMPANY} is not liable for indirect, incidental or consequential damages, or for any losses
          related to pools, wagers or payouts arranged by users. Our total liability for any claim is limited to the amount you paid us in the 12
          months before the claim.
        </p>
      </Section>
      <Section title="Governing law">
        <p>These terms are governed by the laws of the State of Michigan, without regard to conflict-of-law rules.</p>
      </Section>
      <Section title="Contact">
        <p>
          Questions about these terms: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
        </p>
      </Section>
    </>
  );
}

function Privacy() {
  return (
    <>
      <h1>Privacy Policy</h1>
      <p className="muted small">Last updated December 12, 2026</p>
      <p>This policy explains what GotSquares, operated by {COMPANY}, collects and how it's used. We keep it to what the Service needs.</p>
      <Section title="What we collect">
        <ul>
          <li><b>Commissioners:</b> email address, optional name, and a securely hashed password (we never see or store your actual password).</li>
          <li><b>Signup source:</b> when available, the search engine or campaign labels that led you to GotSquares.</li>
          <li><b>Players:</b> the name they type when joining a board, and an optional phone number or email that only the board's commissioner can see.</li>
          <li><b>Boards:</b> pool settings, squares, slots, picks, tiebreakers, scores, payment status marks and an activity log.</li>
          <li><b>Payments:</b> handled by Stripe. We receive a record that a payment happened (amount, date, email) but never your card number.</li>
          <li><b>Technical data:</b> standard server logs such as IP address and request times, used for security and troubleshooting.</li>
        </ul>
      </Section>
      <Section title="Cookies and local storage">
        <p>
          We use a cookie to keep commissioners logged in. A separate first-party session cookie can keep a recognized search source or campaign
          label until you sign up. We don't save the referring page URL with your account. Your browser remembers your name, contact details, claims, picks and editing tokens so you can manage entries on this device. We don't use third-party advertising cookies.
        </p>
      </Section>
      <Section title="How we use it">
        <ul>
          <li>To run boards, show results and let commissioners manage their pools.</li>
          <li>To process board fees and keep records required for accounting.</li>
          <li>To keep the Service secure and fix problems.</li>
          <li>To see how new commissioners find GotSquares.</li>
          <li>To answer you when you contact us.</li>
        </ul>
        <p>We don't sell your information, and we don't share it for advertising.</p>
      </Section>
      <Section title="Who we share it with">
        <ul>
          <li><b>Railway</b> hosts the app and its database.</li>
          <li><b>Stripe</b> processes payments.</li>
          <li><b>Cloudflare</b> provides DNS for our domain.</li>
          <li><b>balldontlie</b> provides scores and rosters. We request schedules, games and teams without sending guest information.</li>
        </ul>
        <p>Anyone with the board or linked party URL can view player names. Prop picks and tiebreakers become visible when entries lock.</p>
      </Section>
      <Section title="Keeping and deleting data">
        <p>
          We keep account and board data while your account is active. Commissioners can delete a board at any time, which removes its entries, squares,
          scores and log. To delete your account or ask what we hold about you, email us and we'll take care of it. Payment records may be kept as
          long as tax and accounting rules require.
        </p>
      </Section>
      <Section title="Children">
        <p>GotSquares is for adults 18 and over. We don't knowingly collect information from anyone under 18.</p>
      </Section>
      <Section title="Contact">
        <p>
          Privacy questions or requests: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
        </p>
      </Section>
    </>
  );
}

function Refunds() {
  return (
    <>
      <h1>Refund Policy</h1>
      <p className="muted small">Last updated {UPDATED}</p>
      <p>This policy covers the fee commissioners pay GotSquares to activate a board. Money between commissioners and players never goes through us, so we can't refund entry fees or pots.</p>
      <Section title="When you can get a refund">
        <ul>
          <li><b>Board not used:</b> if no squares on the board have been claimed, request a refund within 14 days of payment for a full refund.</li>
          <li><b>Our mistake:</b> if you were charged twice, charged in error, or a problem on our side kept the board from working, we'll refund it.</li>
        </ul>
      </Section>
      <Section title="When refunds aren't available">
        <p>
          Once players have claimed squares on a board, the board fee is non-refundable, except where we made an error or where the law requires
          otherwise.
        </p>
      </Section>
      <Section title="How to ask">
        <p>
          Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> from the address on your account with the board name. We aim to reply
          within 2 business days. Approved refunds go back to your original payment method through Stripe and usually arrive within 5 to 10
          business days.
        </p>
      </Section>
    </>
  );
}

export default function Legal({ config }) {
  const { pathname } = useLocation();
  useEffect(() => window.scrollTo(0, 0), [pathname]);
  const page = pathname.startsWith('/privacy') ? <Privacy /> : pathname.startsWith('/refunds') ? <Refunds /> : <Terms />;
  return (
    <>
      <TopBar
        right={config?.user ? <Link className="btn ghost sm" to="/">Your pools</Link> : <Link className="btn primary sm" to="/signup">Get started</Link>}
      />
      <div className="wrap legal" style={{ maxWidth: 760, paddingBottom: 40 }}>
        <div className="card stack">{page}</div>
      </div>
      <Footer />
    </>
  );
}
