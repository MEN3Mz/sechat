import React from 'react';
export default function Logo({ size = 80 }) {
 return <svg width={size} height={size} viewBox="0 0 100 100" fill="none" role="img" aria-label="Sechat emblem">
 <path d="M50 4 82 17 96 50 82 83 50 96 18 83 4 50 18 17Z" stroke="currentColor" strokeWidth="1.5"/>
 {Array.from({length:7}, (_,i)=><path key={i} d="M50 45 43 28 50 13 57 28Z" fill="currentColor" transform={`rotate(${i*360/7} 50 50)`}/>)}
 <circle cx="50" cy="50" r="3" fill="currentColor"/>
 </svg>;
}
