"use client";

import { ArrowUpRight } from "@phosphor-icons/react";
import { personalInfo } from "@/lib/detail-content";
import StudioNav from "@/components/studio/StudioNav";
import WorkGallery from "@/components/studio/WorkGallery";
import ContactCardMotion from "@/components/studio/ContactCardMotion";
import "./studio.css";
import "./work-gallery.css";

export default function Home() {
  return (
    <div className="studio">
      {process.env.NODE_ENV === "development" && <link rel="stylesheet" href="/gallery-type-preview.css" />}
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <StudioNav />
      <main id="main" className="gallery-main">
        <WorkGallery />
      </main>
      <footer className="studio-footer">
        <a
          className="contact-card footer-contact-card"
          href={`mailto:${personalInfo.email}`}
          aria-label={`Email Winston Gu at ${personalInfo.email}`}
        >
          <ContactCardMotion />
          <span className="contact-card-doggo" aria-hidden="true">
            <img src="/images/cat-mark.png" alt="" width="792" height="411" />
          </span>
          <span className="contact-card-copy">
            <h2>Winston Gu</h2>
            <span className="contact-card-email">{personalInfo.email}</span>
          </span>
        </a>
        <div>
          <a
            href={personalInfo.social.linkedin}
            target="_blank"
            rel="noreferrer"
          >
            LinkedIn <ArrowUpRight size={14} />
          </a>
          <a href={personalInfo.social.github} target="_blank" rel="noreferrer">
            GitHub <ArrowUpRight size={14} />
          </a>
          <a href="#">Back to top ↑</a>
        </div>
      </footer>
    </div>
  );
}
