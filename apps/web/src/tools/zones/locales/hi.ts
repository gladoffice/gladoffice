// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  date: 'तारीख',
  chooseDate: 'तारीख चुनें',
  previousMonth: 'पिछला महीना',
  nextMonth: 'अगला महीना',
  time: '{city} में समय',
  now: 'अभी',
  copy: 'सभी शहरों में इस पल का समय कॉपी करें',
  add: 'शहर, देश या क्षेत्र जोड़ें',
  nothingFound: 'कोई शहर नहीं मिला। पास का कोई बड़ा शहर, या देश या क्षेत्र खोजें।',
  yourTime: 'आपका समय',
  remove: '{city} हटाएँ',
  workingHours: 'काम के घंटे, {from} से {to}',
  everyone: 'सभी शहरों में काम के घंटे',
  nobody: 'ऐसा कोई समय नहीं है जब सभी शहरों में काम के घंटे हों।',
  forward: '{date} को घड़ियाँ {time} आगे होंगी',
  back: '{date} को घड़ियाँ {time} पीछे होंगी',
} satisfies Record<keyof typeof en, string>
