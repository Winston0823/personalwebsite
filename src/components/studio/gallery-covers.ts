type GalleryCover = {
  src: string;
  zoom: number;
  position: readonly [number, number];
};

export const galleryCovers: Partial<Record<string, GalleryCover>> = {
  "project-usc-racing": {
    src: "/images/usc-racing/gallery-cover.webp",
    zoom: 1.23,
    position: [.16, .64],
  },
  "project-5": {
    src: "/images/awl/gallery-cover.webp",
    zoom: 1,
    position: [.34, .51],
  },
  "project-6": {
    src: "/images/sublime/gallery-cover.webp",
    zoom: 1,
    position: [.25, .68],
  },
  "project-7": {
    src: "/images/unrealtor/gallery-cover.webp",
    zoom: 1,
    position: [.5, .5],
  },
  "project-1": {
    src: "/images/dreaming/gallery-cover.webp",
    zoom: 1,
    position: [.46, .22],
  },
  "project-ambit": {
    src: "/images/ambit/gallery-cover.webp",
    zoom: 1,
    position: [.49, .49],
  },
};
