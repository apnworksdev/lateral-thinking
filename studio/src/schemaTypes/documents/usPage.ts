import {UsersIcon} from '@sanity/icons'
import {defineArrayMember, defineField, defineType} from 'sanity'

/**
 * About singleton (document type kept as "usPage" so existing content survives).
 * A gallery, client logos, then as many title-and-text blocks as needed.
 * The document id is fixed to "usPage" in the Studio structure.
 */

const textWithLinks = defineArrayMember({
  type: 'block',
  styles: [{title: 'Normal', value: 'normal'}],
  lists: [],
  marks: {
    decorators: [],
    annotations: [
      {
        name: 'link',
        type: 'object',
        title: 'Enlace',
        fields: [
          defineField({
            name: 'href',
            type: 'url',
            title: 'URL',
            description:
              'Un correo se abre en el mail. Puedes pegarlo tal cual: info@lateralthinking.barcelona',
            validation: (rule) =>
              rule.uri({
                allowRelative: true,
                scheme: ['http', 'https', 'mailto', 'tel'],
              }),
          }),
        ],
      },
      {
        name: 'form',
        type: 'object',
        title: 'Formulario',
        fields: [
          defineField({
            name: 'note',
            type: 'string',
            title: 'Nota',
            description: 'Este texto abre el formulario de contacto. No hace falta rellenar nada.',
            readOnly: true,
            initialValue: 'Abre el formulario',
          }),
        ],
      },
    ],
  },
})

export default defineType({
  name: 'usPage',
  title: 'About',
  type: 'document',
  icon: UsersIcon,
  fields: [
    defineField({
      name: 'images',
      title: 'Galería',
      type: 'array',
      options: {layout: 'grid'},
      of: [
        defineArrayMember({
          type: 'image',
          options: {hotspot: true},
          fields: [
            defineField({
              name: 'alt',
              title: 'Texto alternativo',
              type: 'string',
              description: 'Describe la imagen para quien no pueda verla.',
              validation: (rule) => rule.required(),
            }),
          ],
        }),
      ],
    }),
    defineField({
      name: 'logos',
      title: 'Logos de clientes',
      type: 'array',
      options: {layout: 'grid'},
      description:
        'Sustituye al apartado [LOGOS] de los textos. Sube PNG o SVG (idealmente fondo transparente). Se ven en gris y a color al pasar el ratón.',
      of: [
        defineArrayMember({
          type: 'image',
          options: {hotspot: false},
          fields: [
            defineField({
              name: 'alt',
              title: 'Nombre del cliente',
              type: 'string',
              validation: (rule) => rule.required(),
            }),
            defineField({
              name: 'href',
              title: 'Enlace (opcional)',
              type: 'url',
              validation: (rule) => rule.uri({scheme: ['http', 'https']}),
            }),
          ],
        }),
      ],
    }),
    defineField({
      name: 'formTitle',
      title: 'Título del formulario',
      type: 'text',
      rows: 3,
      description:
        'El título que aparece al abrir el formulario de contacto. Se muestra en la página Contact, no en About.',
    }),
    defineField({
      name: 'sections',
      title: 'Apartados',
      type: 'array',
      of: [
        defineArrayMember({
          type: 'object',
          name: 'usSection',
          title: 'Apartado',
          fields: [
            defineField({
              name: 'title',
              title: 'Título',
              type: 'string',
              validation: (rule) => rule.required(),
            }),
            defineField({
              name: 'text',
              title: 'Texto',
              type: 'array',
              description:
                'Escribe [LOGOS] en un párrafo propio para mostrar ahí la rejilla de logos. Un enlace Formulario apunta a /contact.',
              of: [textWithLinks],
              validation: (rule) => rule.required(),
            }),
          ],
          preview: {
            select: {title: 'title'},
            prepare({title}) {
              return {title: title || 'Apartado'}
            },
          },
        }),
      ],
    }),
    defineField({
      name: 'seo',
      title: 'SEO',
      type: 'seo',
      description: 'Optional. Overrides the page title, description and share image for search engines and social previews.',
    }),
  ],
  preview: {
    prepare() {
      return {title: 'About'}
    },
  },
})
