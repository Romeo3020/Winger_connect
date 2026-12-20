"use client";

import { useState } from "react";

export function ProductGallery({
  images,
  title,
}: {
  images: { url: string; altText: string }[];
  title: string;
}) {
  const [active, setActive] = useState(0);
  const current = images[active] ?? images[0];
  if (!current) {
    return <div className="gallery-main" aria-label="No image available" />;
  }
  return (
    <div>
      <div className="gallery-main">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={current.url} alt={current.altText || title} />
      </div>
      {images.length > 1 ? (
        <div className="gallery-thumbs">
          {images.map((image, index) => (
            <button
              key={image.url}
              type="button"
              onClick={() => setActive(index)}
              aria-label={`View image ${index + 1}`}
              aria-current={index === active}
              style={{
                padding: 0,
                border: index === active ? "2px solid var(--forest)" : "1px solid rgba(11,31,69,0.12)",
                borderRadius: "8px",
                overflow: "hidden",
                background: "none",
                cursor: "pointer",
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={image.url} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
