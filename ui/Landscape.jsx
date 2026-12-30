import React from 'react'

function Pines({x,y,n,step,color,slope,size}) {
  return <g fill={color}>{Array.from({length:n},(_,i)=>{
    const h = (0.38+0.62*Math.abs(Math.sin(i*73.1+1)))*size
    return <path key={i} transform={`translate(${x+i*step} ${y+i*slope}) scale(${h/100})`}
      d="M0 -100L-6 -73L-3 -75L-12 -56L-7 -59L-16 -37L-9 -41L-21 -13L-4 -17L-3 6H3L4 -17L20 -13L11 -36L16 -33L8 -58L12 -54L4 -76L7 -74Z"/>
  })}</g>
}

export default function Landscape() {
  return <svg className="scene" viewBox="0 0 600 310" preserveAspectRatio="none" aria-hidden="true">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2=".35" y2="1">
        <stop stopColor="#c9c8ff"/><stop offset=".42" stopColor="#f1d8f1"/><stop offset=".72" stopColor="#ffccab"/><stop offset="1" stopColor="#ff996e"/>
      </linearGradient>
      <radialGradient id="glow"><stop stopColor="#fffbd3"/><stop offset=".4" stopColor="#ffe7ac" stopOpacity=".88"/><stop offset="1" stopColor="#ffaf7a" stopOpacity="0"/></radialGradient>
      <linearGradient id="water" x2="0" y2="1"><stop stopColor="#ffd8af"/><stop offset="1" stopColor="#ae8fcf"/></linearGradient>
      <filter id="paper"><feTurbulence type="fractalNoise" baseFrequency=".68" numOctaves="3" stitchTiles="stitch"/></filter>
    </defs>
    <path fill="url(#sky)" d="M0 0H600V310H0Z"/>
    <circle fill="url(#glow)" cx="437" cy="153" r="177"/>
    <g fill="#fff6e2" opacity=".62">
      <path d="M255 111Q291 105 317 104Q339 91 361 102L394 108Z"/>
      <path d="M456 82L525 75Q546 60 575 67L600 58V73Z"/>
      <path d="M353 133L390 127L480 130Z"/>
    </g>
    <circle fill="#fff8d9" cx="437" cy="153" r="49"/>
    <path fill="#f5ac9e" d="M0 150L91 143L205 196L261 160L285 158L320 140L384 174L429 188L470 161L509 167L600 121V310H0Z"/>
    <path fill="#d891a7" d="M0 153L33 142L65 147L164 181L196 179L251 202L298 186L332 165L385 190L417 198L466 185L524 151L566 140L600 112V310H0Z"/>
    <path fill="#ae81b5" d="M0 166L46 155L112 185L172 196L208 193L290 204L327 200L382 217L440 206L497 186L513 184L556 159L600 152V310H0Z"/>
    <path fill="url(#water)" d="M0 216H600V310H0Z"/>
    <path fill="#ffe6bc" d="M360 218H485L414 224L472 228L406 231L461 234L372 238L413 232L389 228L428 221Z"/>
    <path fill="#8a70af" d="M0 177L90 178L156 208L243 215L295 228L395 244L95 269H0Z"/>
    <path fill="#7666a5" d="M600 170L532 201L490 214L477 223L451 231L530 234L600 230Z"/>
    <Pines x={493} y={222} n={25} step={5} size={29} slope={-1.8} color="#7666a5"/>
    <path fill="#635596" d="M0 203L87 220L156 249L259 260L341 282L420 310H0Z"/>
    <Pines x={-5} y={218} n={33} step={7} size={38} slope={1.65} color="#635596"/>
    <path fill="#4b477e" d="M600 206L537 236L459 254L398 276L327 282L240 310H600Z"/>
    <Pines x={377} y={289} n={42} step={6} size={44} slope={-1.7} color="#4b477e"/>
    <path fill="#373561" d="M0 220Q118 264 212 282L329 310H0ZM600 238Q524 271 385 310H600Z"/>
    <Pines x={-3} y={255} n={11} step={12} size={100} slope={4} color="#373561"/>
    <Pines x={467} y={305} n={12} step={13} size={116} slope={-3} color="#373561"/>
    <g fill="none" stroke="#514771" strokeWidth="2.7" strokeLinecap="round">
      <path d="M326 71Q338 68 345 78Q348 67 359 65M370 45Q376 44 381 50Q384 43 392 42M299 90Q304 88 309 93Q312 88 318 88"/>
    </g>
    <path filter="url(#paper)" opacity=".105" d="M0 0H600V310H0Z"/>
  </svg>
}
