.section .multiboot,"a"
.align 8
.long 0xe85250d6
.long 0
.long 24
.long -(0xe85250d6 + 24)
.short 0
.short 0
.long 8
.section .text
.code32
.global _start
.extern kernel_main
_start:
 cli
 lgdt gdt_ptr
 ljmp $0x08,$1f
1:
 mov $0x10,%ax
 mov %ax,%ds
 mov %ax,%es
 mov %ax,%ss
 mov $stack_top,%esp
 mov $0x3f8,%dx
 mov 
2: hlt
 jmp 2b
.section .data
.align 8
gdt:
.quad 0
.quad 0x00CF9A000000FFFF
.quad 0x00CF92000000FFFF
gdt_end:
gdt_ptr:
.word gdt_end-gdt-1
.long gdt
.section .bss
.align 16
.skip 8192
stack_top:
S',%al
 outb %al,%dx
 call kernel_main
2: hlt
 jmp 2b
.section .data
.align 8
gdt:
.quad 0
.quad 0x00CF9A000000FFFF
.quad 0x00CF92000000FFFF
gdt_end:
gdt_ptr:
.word gdt_end-gdt-1
.long gdt
.section .bss
.align 16
.skip 8192
stack_top:
