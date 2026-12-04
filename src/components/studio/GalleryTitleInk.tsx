"use client";

import { useLayoutEffect, useRef } from "react";
import { attachTitleInk } from "./gallery-title-ink";
import "./gallery-title-ink.css";

type TitleTextProps = { text: string; stackArticle: boolean };

export function GalleryTitleText({ text, stackArticle }: TitleTextProps) {
  if (!stackArticle) return text;
  const [article, word] = text.toUpperCase().split(" ");
  return <><span className="gallery-title-article" data-stacked={word !== undefined}>{article}</span>{word}</>;
}

export default function GalleryTitleInk({ text, stackArticle }: TitleTextProps) {
  const source = useRef<HTMLSpanElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const ink = useRef<ReturnType<typeof attachTitleInk>>(undefined);

  useLayoutEffect(() => {
    if (!canvas.current || !source.current) return;
    ink.current = attachTitleInk(canvas.current, source.current);
    return () => ink.current?.dispose();
  }, []);

  useLayoutEffect(() => {
    ink.current?.layout();
  }, [text, stackArticle]);

  return (
    <>
      <span className="gallery-ink-source" ref={source}><GalleryTitleText text={text} stackArticle={stackArticle} /></span>
      <canvas ref={canvas} className="gallery-ink-canvas" aria-hidden="true" />
    </>
  );
}
