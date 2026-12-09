import type {ReactNode} from 'react'

export function DitherFlow({children,className}: {children:ReactNode;className?:string}) {
  return <div className={className?'hero-review-flow '+className:'hero-review-flow'}>
    {children}
  </div>
}
