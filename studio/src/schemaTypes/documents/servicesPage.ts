import {CaseIcon} from '@sanity/icons'
import {defineArrayMember, defineField, defineType} from 'sanity'

/**
 * Services singleton. A default gallery, one main text, then categories with
 * services (each service can carry its own constellation images). Legacy
 * title-and-text "sections" are still readable. The document id is fixed to "servicesPage" in the Studio structure.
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
    ],
  },
})

export default defineType({
  name: 'servicesPage',
  title: 'Servicios',
  type: 'document',
  icon: CaseIcon,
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
      name: 'lead',
      title: 'Texto principal',
      type: 'array',
      of: [textWithLinks],
    }),
    defineField({
      name: 'categories',
      title: 'Categorías',
      description:
        'Por ejemplo "Brands Beyond Walls" y "Brands in Store". Cada categoría tiene una descripción corta y una lista de servicios desplegable.',
      type: 'array',
      of: [
        defineArrayMember({
          type: 'object',
          name: 'serviceCategory',
          title: 'Categoría',
          fields: [
            defineField({
              name: 'title',
              title: 'Título',
              type: 'string',
              validation: (rule) => rule.required(),
            }),
            defineField({
              name: 'description',
              title: 'Descripción corta',
              type: 'text',
              rows: 3,
            }),
            defineField({
              name: 'services',
              title: 'Servicios',
              type: 'array',
              of: [
                defineArrayMember({
                  type: 'object',
                  name: 'service',
                  title: 'Servicio',
                  fields: [
                    defineField({
                      name: 'name',
                      title: 'Nombre',
                      type: 'string',
                      validation: (rule) => rule.required(),
                    }),
                    defineField({
                      name: 'description',
                      title: 'Descripción',
                      type: 'array',
                      of: [textWithLinks],
                    }),
                    defineField({
                      name: 'images',
                      title: 'Imágenes de la constelación',
                      description:
                        'Se muestran en la constelación lateral al pulsar este servicio. Si está vacío se usan marcadores de posición.',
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
                  ],
                  preview: {
                    select: {title: 'name', media: 'images.0'},
                    prepare({title, media}) {
                      return {title: title || 'Servicio', media}
                    },
                  },
                }),
              ],
            }),
          ],
          preview: {
            select: {title: 'title', services: 'services'},
            prepare({title, services}) {
              const count = Array.isArray(services) ? services.length : 0
              return {title: title || 'Categoría', subtitle: `${count} servicios`}
            },
          },
        }),
      ],
    }),
    defineField({
      name: 'sections',
      title: 'Apartados (antiguo)',
      description: 'Formato anterior. Usa "Categorías"; esto solo se muestra si no hay categorías.',
      hidden: ({document}) => !Array.isArray(document?.sections) || document.sections.length === 0,
      type: 'array',
      of: [
        defineArrayMember({
          type: 'object',
          name: 'serviceSection',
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
  ],
  preview: {
    prepare() {
      return {title: 'Servicios'}
    },
  },
})
