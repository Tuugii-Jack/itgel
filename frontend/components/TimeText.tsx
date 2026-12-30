/** «Маргааш 10:00-д эхэлнэ»: нарийн нүдэнд цаг нь зураасаараа хоёр мөрөнд хуваагдахгүй. */
export const TimeText = ({ text }: { text: string }) => <span>{text.split(/(\d\d:\d\d-д)/).map((part, i) => (i % 2 ? <span key={i} className="whitespace-nowrap">{part}</span> : part))}</span>;
