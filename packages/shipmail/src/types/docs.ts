export type SearchDocsParams = {
  readonly q: string;
  readonly limit?: number | undefined;
};

export type DocsSearchResult = {
  readonly object: "docs_result";
  readonly title: string;
  readonly heading: string | null;
  readonly url: string;
  readonly text: string;
};

export type DocsSearchResponse = {
  readonly object: "list";
  readonly data: readonly DocsSearchResult[];
};
