// Safari and iPhone from https://magicui.design (MIT; see LICENSE.md).
export function Safari() {
  return (
    <div className="showcase-safari">
      <svg viewBox="0 0 1200 52" aria-hidden="true">
        <circle cx="27" cy="25" r="6" />
        <circle cx="47" cy="25" r="6" />
        <circle cx="67" cy="25" r="6" />
        <rect x="286" y="11" width="666" height="30" rx="7" />
      </svg>
    </div>
  )
}

export function Iphone() {
  return (
    <div className="showcase-phone">
      <svg viewBox="0 0 432 882" aria-hidden="true">
        <path d="M6 74C6 35.34 37.34 4 76 4H356C394.66 4 426 35.34 426 74V808C426 846.66 394.66 878 356 878H76C37.34 878 6 846.66 6 808V74Z" />
        <path d="M0 227h6v40H0Zm0 65h6v64H0Zm0 82h6v64H0Zm426-81h6v96h-6Z" />
      </svg>
    </div>
  )
}
