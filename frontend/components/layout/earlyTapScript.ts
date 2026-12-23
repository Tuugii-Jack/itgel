/** Layout-ийн HTML-ийн эхэнд, JS ачаалагдахаас өмнө ажиллана. */
export const CATCH_EARLY_TAPS = `window.earlyTap={};document.addEventListener("click",function(e){var b=window.earlyTap&&e.target.closest("button[type=button]");if(!b)return;if(earlyTap.button)earlyTap.button.style.opacity="";earlyTap.button=b;b.style.opacity="0.6"},true)`;
