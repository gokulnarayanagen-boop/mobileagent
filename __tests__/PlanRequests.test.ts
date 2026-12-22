import { bestTitle, parsePlanRequest } from '../src/plans/planRequests';
import { tidyRequest } from '../src/agent/Normalize';

const kind = (said: string) => parsePlanRequest(tidyRequest(said))?.kind ?? null;

describe('what is asked of the plans', () => {
  test.each([
    ["what's on tomorrow", 'agenda'],
    ["what's on my calendar today", 'agenda'],
    ['What do I have today?', 'agenda'],
    ['show my calendar', 'agenda'],
    ['do I have any meetings tomorrow', 'agenda'],
    ['am I free on Friday', 'agenda'],
    ['what are my plans for tomorrow', 'agenda'],
    ["today's schedule", 'agenda'],
    ['how does my day look', 'agenda'],
    ['anything planned this weekend', 'agenda'],
    ['when is my next meeting', 'agenda'],
    ['show my plans', 'agenda'],
    ['my schedule for this week', 'agenda'],
    ['remind me to call mom at 7', 'reminder'],
    ['set a reminder for 5 pm to pick up the kids', 'reminder'],
    ["don't let me forget to call Ravi", 'reminder'],
    ['show my reminders', 'list_reminders'],
    ['what are my reminders', 'list_reminders'],
    ['cancel the reminder about calling mom', 'cancel_reminder'],
    ['delete all my reminders', 'cancel_reminder'],
    ['add a meeting with Ravi tomorrow at 5', 'add_event'],
    ['put dentist appointment on friday at 4 in my calendar', 'add_event'],
    ['schedule a call with Priya tomorrow at 11', 'add_event'],
    ['cancel my dentist appointment', 'cancel_event'],
  ])('%s → %s', (said, want) => {
    expect(kind(said)).toBe(want);
  });

  test.each([
    'my day was awful',
    'best plans for Jio recharge',
    "I'm busy right now, explain gravity later",
    'what is on Netflix tonight',
    'what do I have to do to get a passport',
    'how to create an event in Excel',
    'what is an appointment letter',
    'make a call to Ravi',
    'write a schedule for studying',
    'what is on my screen',
    'plan a trip to Goa',
    'book a cab',
    'I have a meeting tomorrow, what should I wear',
  ])('not about the plans: %s', said => {
    expect(kind(said)).toBeNull();
  });

  test('a reminder is found by its words, not its exact title', () => {
    const items = [{ title: 'Call mom' }, { title: 'Pay rent' }, { title: 'Call Ravi' }];
    expect(bestTitle('calling mom', items)?.title).toBe('Call mom');
    expect(bestTitle('rent', items)?.title).toBe('Pay rent');
    expect(bestTitle('call', items)).toBeNull();
    expect(bestTitle('gym', items)).toBeNull();
  });
});
