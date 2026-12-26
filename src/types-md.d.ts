/** 글 파일을 글자로 넣는다 (esbuild의 --loader:.md=text, vitest) */
declare module "*.md?raw" {
  const text: string;
  export default text;
}
