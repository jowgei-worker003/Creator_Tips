import { ArrowLeft, ShieldCheck } from 'lucide-react';
import {
  CONTRIBUTION_ACKNOWLEDGEMENT_TEXT,
  CONTRIBUTION_POLICY_SECTIONS,
  CONTRIBUTION_POLICY_VERSION,
} from '../config/policy.ts';

interface PolicyPageProps {
  onNavigate: (path: string) => void;
}

export function PolicyPage({ onNavigate }: PolicyPageProps) {
  return (
    <div className="flex min-h-screen flex-col bg-[#FAFAF9] text-[#141413]">
      <header className="sticky top-0 z-30 border-b border-[#ECECE6] bg-[#FAFAF9]/92 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between px-4 sm:px-6">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
            className="font-display text-lg font-medium tracking-tight text-[#141413]"
          >
            Gratilo
          </a>
          <button
            type="button"
            onClick={() => {
              if (window.history.length > 1) {
                window.history.back();
              } else {
                onNavigate('/');
              }
            }}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-[#57534E] hover:bg-[#EFEFEA] hover:text-[#141413]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back</span>
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-10 sm:px-6">
        <article className="rounded-2xl border border-[#E5E5E0] bg-white p-6 sm:p-8 space-y-6">
          <div className="space-y-2 border-b border-[#ECECE6] pb-5">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[#F4F8F5] px-3 py-1 text-[11px] font-semibold text-[#1B4332]">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Policy version {CONTRIBUTION_POLICY_VERSION}</span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-medium text-[#141413]">
              Contribution Acknowledgement &amp; Refund Policy
            </h1>
            <p className="text-sm leading-relaxed text-[#57534E]">
              Please review how voluntary creator contributions work on Gratilo (gratilo.co.ke) before authorizing a payment.
            </p>
          </div>

          <div className="rounded-xl border border-[#1B4332]/20 bg-[#F8FAF8] p-4 space-y-1.5">
            <p className="text-xs font-semibold text-[#1B4332]">
              Required Supporter Acknowledgement
            </p>
            <p className="text-xs sm:text-sm leading-relaxed text-[#3F3D39]">
              {CONTRIBUTION_ACKNOWLEDGEMENT_TEXT}
            </p>
          </div>

          <div className="space-y-5">
            {CONTRIBUTION_POLICY_SECTIONS.map((section) => (
              <section key={section.title} className="space-y-1.5">
                <h2 className="font-display text-lg font-medium text-[#141413]">
                  {section.title}
                </h2>
                <p className="text-sm leading-relaxed text-[#57534E]">
                  {section.body}
                </p>
              </section>
            ))}
          </div>
        </article>
      </main>

      <footer className="border-t border-[#ECECE6] bg-white py-5">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 px-4 text-xs text-[#78716C] sm:px-6">
          <span>Gratilo · gratilo.co.ke</span>
          <span>Questions: hello@gratilo.co.ke</span>
        </div>
      </footer>
    </div>
  );
}
