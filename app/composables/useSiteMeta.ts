import { siteOrigin } from '#shared/site-origin'

const NAME = 'Patok'
const TITLE = 'Google Maps ke GPX tanpa berubah jadi rute mobil'
const DESCRIPTION
  = 'Tempel link rute Google Maps, cek di peta, lalu unduh GPX-nya. Jalan kaki tetap jalan kaki, sepeda tetap sepeda, motor tetap motor. Gratis, tanpa daftar.'
// Bukti kepemilikan untuk Google Search Console. Dicek berkala, jadi jangan dihapus setelah berhasil.
const GOOGLE_VERIFICATION = 'O5teQhuItAchccS3iBoMtBRCPLpz_8C2cpKW0cRAJDE'

/**
 * Yang dibaca mesin pencari dan aplikasi chat. Alamatnya selalu lengkap dan tanpa parameter, karena
 * aplikasi chat tidak mengenali alamat gambar yang pendek.
 */
export function useSiteMeta() {
  const home = `${siteOrigin(useRuntimeConfig().public.siteUrl, useRequestURL())}/`
  // Dibuat dengan `npm run images`.
  const image = `${home}share.png`

  useSeoMeta({
    title: `${TITLE} | ${NAME}`,
    description: DESCRIPTION,
    robots: 'max-image-preview:large',
    googleSiteVerification: GOOGLE_VERIFICATION,
    ogType: 'website',
    ogSiteName: NAME,
    ogLocale: 'id_ID',
    ogUrl: home,
    ogTitle: TITLE,
    ogDescription: DESCRIPTION,
    ogImage: image,
    ogImageType: 'image/png',
    ogImageWidth: 1200,
    ogImageHeight: 630,
    ogImageAlt: 'Rute Google Maps jadi GPX. Peta rute jalan kaki dari Monas ke Kota Tua, dengan pilihan jalan kaki, sepeda, motor, dan mobil.',
    twitterCard: 'summary_large_image',
  })

  useHead({
    link: [{ rel: 'canonical', href: home }],
    script: [{
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        '@graph': [
          { '@type': 'WebSite', 'name': NAME, 'url': home, 'inLanguage': 'id' },
          {
            '@type': 'WebApplication',
            'name': NAME,
            'url': home,
            'description': DESCRIPTION,
            'image': image,
            'applicationCategory': 'TravelApplication',
            'operatingSystem': 'Any',
            'inLanguage': 'id',
            'offers': { '@type': 'Offer', 'price': 0, 'priceCurrency': 'IDR' },
          },
        ],
      }),
    }],
  })
}
