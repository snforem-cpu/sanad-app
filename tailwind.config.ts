import type { Config } from "tailwindcss";
const config: Config = { content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"], theme: { extend: { colors: { sanad: { 50:"#effaf6",100:"#d8f3e8",500:"#15966b",600:"#107b59",700:"#106248",900:"#103d31" } } } }, plugins: [] };
export default config;
