import React from "react";

export function Mark() {
  return (
    <svg
      viewBox="0 0 42 42"
      width="38"
      height="38"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M22 0C23 13 27 17 42 20C28 22 23 27 21 42C19 27 15 23 0 21C15 18 19 14 22 0Z" />
      <path d="M35 0L37 5L42 7L37 8L35 14L33 8L28 7L33 5Z" />
      <ellipse
        cx="21"
        cy="21"
        rx="3.3"
        ry="7"
        fill="white"
        transform="rotate(32 21 21)"
      />
    </svg>
  );
}

export function Muse({ level = 0 }) {
  const pat = React.useRef(null);
  function greet() {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const g = pat.current;
    g.getAnimations().forEach((a) => a.cancel());
    g.animate(
      [
        { transform: "translateY(0)" },
        { transform: "translateY(3px) scale(1.05,.94)", offset: 0.2 },
        { transform: "translateY(-13px) rotate(5deg)", offset: 0.48 },
        { transform: "translateY(1px) scale(1.03,.96)", offset: 0.78 },
        { transform: "translateY(0)" },
      ],
      { duration: 570, easing: "ease-in-out" },
    );
    const love = g.ownerSVGElement.querySelector(".love");
    love.getAnimations().forEach((a) => a.cancel());
    love.animate(
      [
        { opacity: 0, transform: "translateY(18px) scale(.5)" },
        { opacity: 1, transform: "translateY(3px) scale(1.08)", offset: 0.45 },
        { opacity: 0, transform: "translateY(-12px) scale(.92)" },
      ],
      { duration: 1050, easing: "ease-out" },
    );
  }
  return (
    <svg
      viewBox="0 0 320 260"
      className="muse"
      onClick={greet}
      style={{ "--beat": level }}
      aria-hidden="true"
    >
      <g fill="#111">
        <path
          className="star"
          d="M46 66Q48 84 64 87Q48 89 46 108Q44 90 27 87Q44 84 46 66M266 123Q268 136 282 138Q268 140 266 154Q264 140 251 138Q264 136 266 123"
        />
        <path d="M270 63Q271 70 279 72Q271 73 270 82Q269 73 261 72Q269 70 270 63M70 177Q71 186 80 188Q71 189 70 198Q69 190 60 188Q69 186 70 177" />
        <path
          className="note"
          d="M243 31l22-7 4 22c1 9-16 13-16 4 0-5 7-8 12-7l-2-10-16 5 3 15c1 10-16 13-16 5 0-6 7-9 12-8z"
        />
        <ellipse cx="160" cy="237" rx="83" ry="4" opacity=".09" />
        <path
          className="love"
          opacity="0"
          d="M56 59C51 52 38 49 43 40Q47 34 55 42Q62 33 68 39C76 47 62 54 56 59Z"
        />
        <g ref={pat} className="pat">
          <g className="cat">
            <path
              className="tail"
              d="M126 219C66 239 34 212 43 179C46 167 60 160 66 168C75 179 56 185 64 196C72 208 101 196 111 186Z"
            />
            <path d="M108 153Q76 184 92 218Q97 230 117 230L199 230Q225 228 226 208Q230 173 206 151Z" />
            <path
              d="M112 206Q113 223 122 225M206 205Q205 223 196 225"
              fill="none"
              stroke="#fff"
              strokeWidth="2.7"
              strokeLinecap="round"
            />
            <path
              fill="white"
              d="M134 222Q134 201 147 188Q159 196 172 188Q187 200 185 222Q180 229 161 228Q140 229 134 222"
            />
            <g className="beat">
              <g className="head">
                <g transform="rotate(-7 158 111)">
                  <path
                    d="M74 125C63 10 238-18 244 120"
                    stroke="#111"
                    strokeWidth="17"
                    strokeLinecap="round"
                    fill="none"
                  />
                  <path
                    d="M72 115C72 12 224-8 244 104"
                    stroke="white"
                    strokeWidth="2.4"
                    fill="none"
                  />
                  <g className="ear left">
                    <path d="M82 112C75 84 80 45 87 36Q95 27 133 65L113 110Z" />
                    <path
                      fill="white"
                      d="M91 78Q88 57 93 47L114 66Q101 68 91 78"
                    />
                  </g>
                  <g className="ear right">
                    <path d="M183 65Q220 29 228 38Q236 49 231 103L201 110Z" />
                    <path
                      fill="white"
                      d="M201 66L222 48Q226 61 223 80Q214 69 201 66"
                    />
                  </g>
                  <path d="M82 112C83 79 113 57 157 57Q215 57 231 103C247 146 218 182 158 182C102 182 70 154 82 112Z" />
                  <g
                    stroke="white"
                    strokeWidth="4"
                    fill="none"
                    strokeLinecap="round"
                  >
                    <path d="M117 122Q128 134 139 121M177 121Q188 134 199 122" />
                    <path
                      d="M148 140Q154 146 159 137Q164 146 170 140"
                      strokeWidth="3"
                    />
                  </g>
                  <path
                    fill="white"
                    d="M154 133Q159 131 164 133Q159 141 154 133"
                  />
                  <path
                    d="M111 132l-3 5m10-4-3 6m88-6-3 6m10-7-3 5"
                    stroke="white"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                  <g stroke="#111" strokeWidth="4">
                    <rect
                      x="63"
                      y="101"
                      width="32"
                      height="57"
                      rx="15"
                      fill="white"
                      transform="rotate(-8 79 129)"
                    />
                    <rect
                      x="223"
                      y="101"
                      width="32"
                      height="57"
                      rx="15"
                      fill="white"
                      transform="rotate(8 239 129)"
                    />
                  </g>
                  <path
                    d="M91 102L98 152M226 102L220 152"
                    stroke="white"
                    strokeWidth="3"
                    strokeLinecap="round"
                  />
                  <rect
                    x="61"
                    y="110"
                    width="19"
                    height="40"
                    rx="9"
                    transform="rotate(-8 69 130)"
                  />
                  <rect
                    x="238"
                    y="110"
                    width="19"
                    height="40"
                    rx="9"
                    transform="rotate(8 246 130)"
                  />
                </g>
              </g>
            </g>
          </g>
        </g>
      </g>
    </svg>
  );
}

export function SantaHat() {
  return (
    <svg
      className="santaHat"
      viewBox="0 0 42 32"
      aria-hidden="true"
      stroke="#381e23"
      strokeWidth="1.25"
      strokeLinejoin="round"
    >
      <path
        d="M6 17 Q6 3 19 3 C28 2 32 10 38 14 L13 24 Q13 14 16 11 Q10 12 6 17Z"
        fill="#db3947"
      />
      <path d="M14 20 Q20 9 28 9 L16 12Z" stroke="none" fill="#aa2136" />
      <path
        d="M12 21 Q22 14 36 12 C40 12 42 18 38 20 Q25 22 16 28 C12 30 8 24 12 21Z"
        fill="white"
      />
      <circle cx="6" cy="18" r="4.6" fill="white" />
    </svg>
  );
}
