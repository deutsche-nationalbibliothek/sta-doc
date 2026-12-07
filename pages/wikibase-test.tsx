import type { GetServerSideProps } from 'next';

const querySuffix = (
  query: Record<string, string | string[] | undefined>
): string => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      value.forEach((part) => search.append(key, part));
    } else {
      search.set(key, value);
    }
  }
  const serialized = search.toString();
  return serialized ? `?${serialized}` : '';
};

/** Permanent redirect from the old spike route name. */
export const getServerSideProps: GetServerSideProps = async ({ query }) => ({
  redirect: {
    destination: `/wikibase-editor${querySuffix(query)}`,
    permanent: true,
  },
});

export default function WikibaseTestRedirect() {
  return null;
}